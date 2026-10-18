import type { Readable, Writable } from 'node:stream'

/**
 * The Chrome DevTools Protocol over the pipe cc-haha is started with
 * (`--remote-debugging-pipe`): JSON messages separated by NUL bytes, written to
 * the child's fd 3 and read from its fd 4. No port is opened, so no other
 * program on the computer can connect; the connection lives exactly as long as
 * this process holds the pipe.
 */

export type CdpEvent = { method: string; params: Record<string, unknown>; sessionId?: string }
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout>; method: string }

export class CdpError extends Error {
  constructor(method: string, message: string) {
    super(`${method}: ${message}`)
    this.name = 'CdpError'
  }
}

export class CdpPipe {
  #out: Writable
  #nextId = 1
  #pending = new Map<number, Pending>()
  #listeners = new Set<(e: CdpEvent) => void>()
  #closed = false
  #chunks: Buffer[] = []
  #onClose: Array<() => void> = []
  timeoutMs = 30_000
  /** Called with every message in and out, for `--trace`. */
  trace: ((direction: '>' | '<', text: string) => void) | null = null

  constructor(out: Writable, input: Readable) {
    this.#out = out
    input.on('data', (chunk: Buffer) => this.#receive(chunk))
    input.on('end', () => this.#close())
    input.on('close', () => this.#close())
    input.on('error', () => this.#close())
    out.on('error', () => this.#close())
  }

  get closed() { return this.#closed }

  #receive(chunk: Buffer) {
    let start = 0
    for (let i = chunk.indexOf(0); i !== -1; i = chunk.indexOf(0, start)) {
      this.#chunks.push(chunk.subarray(start, i))
      const text = Buffer.concat(this.#chunks).toString('utf8')
      this.#chunks = []
      start = i + 1
      this.#dispatch(text)
    }
    if (start < chunk.length) this.#chunks.push(chunk.subarray(start))
  }

  #dispatch(text: string) {
    this.trace?.('<', text)
    let msg: { id?: number; result?: unknown; error?: { message?: string }; method?: string; params?: Record<string, unknown>; sessionId?: string }
    try { msg = JSON.parse(text) } catch { return }
    if (typeof msg.id === 'number') {
      const p = this.#pending.get(msg.id)
      if (!p) return
      this.#pending.delete(msg.id)
      clearTimeout(p.timer)
      if (msg.error) p.reject(new CdpError(p.method, msg.error.message ?? 'failed'))
      else p.resolve(msg.result ?? {})
      return
    }
    if (typeof msg.method === 'string') {
      const event: CdpEvent = { method: msg.method, params: msg.params ?? {}, sessionId: msg.sessionId }
      for (const l of this.#listeners) {
        try { l(event) } catch { /* a listener's failure is its own */ }
      }
    }
  }

  send<T = Record<string, unknown>>(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<T> {
    if (this.#closed) return Promise.reject(new CdpError(method, 'connection closed'))
    const id = this.#nextId++
    const message: Record<string, unknown> = { id, method, params }
    if (sessionId) message.sessionId = sessionId
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id)
        reject(new CdpError(method, 'timed out'))
      }, this.timeoutMs)
      this.#pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer, method })
      const text = JSON.stringify(message)
      this.trace?.('>', text)
      this.#out.write(text + '\0')
    })
  }

  on(listener: (e: CdpEvent) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  onClose(fn: () => void) {
    if (this.#closed) fn()
    else this.#onClose.push(fn)
  }

  #close() {
    if (this.#closed) return
    this.#closed = true
    for (const [, p] of this.#pending) { clearTimeout(p.timer); p.reject(new CdpError(p.method, 'connection closed')) }
    this.#pending.clear()
    for (const fn of this.#onClose.splice(0)) {
      try { fn() } catch { /* ignore */ }
    }
  }

  /** Close the pipe. cc-haha treats this like a request to quit and closes itself. */
  close() {
    try { this.#out.end() } catch { /* already gone */ }
    this.#close()
  }
}

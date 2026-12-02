import type { Readable, Writable } from 'node:stream'
import { createMcpRegistry, type McpContext, type McpPromptDef, type McpResourceDef, type McpToolDef } from './tools.ts'

export const SUPPORTED_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const
export const DEFAULT_PROTOCOL_VERSION = '2024-11-05'
export const MAX_MESSAGE_BYTES = 8 * 1024 * 1024
export const MAX_PENDING_REQUESTS = 64
const MIME_HEADER_LINE = /^[A-Za-z0-9-]+:\s/

export type JsonRpcRequest = {
  jsonrpc?: string
  id?: string | number | null
  method: string
  params?: Record<string, unknown>
}

export type JsonRpcResponse = {
  jsonrpc: '2.0'
  id: string | number | null
  result?: unknown
  error?: { code: number; message: string; data?: unknown }
}

export type FramingMode = 'line' | 'content-length'

export class McpServer {
  readonly serverInfo: { name: string; version: string }
  readonly #tools = new Map<string, McpToolDef>()
  readonly #resources = new Map<string, McpResourceDef>()
  readonly #prompts = new Map<string, McpPromptDef>()

  constructor(ctx: McpContext) {
    this.serverInfo = { name: 'cc-haha-skin', version: ctx.version }
    const reg = createMcpRegistry(ctx)
    for (const tool of reg.tools) this.#tools.set(tool.name, tool)
    for (const res of reg.resources) this.#resources.set(res.uri, res)
    for (const pr of reg.prompts) this.#prompts.set(pr.name, pr)
  }

  /** Handle a single parsed JSON-RPC 2.0 request/notification. Returns `null` for notifications. */
  async handleMessage(msg: unknown): Promise<JsonRpcResponse | null> {
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }
    }
    const req = msg as JsonRpcRequest
    const hasId = req.id !== undefined
    const id = req.id ?? null

    if (typeof req.method !== 'string') {
      return hasId ? { jsonrpc: '2.0', id, error: { code: -32600, message: 'Invalid Request: missing method' } } : null
    }

    // Notifications carry no `id` and MUST NOT produce a JSON-RPC response.
    if (!hasId || req.method.startsWith('notifications/')) {
      return null
    }

    const params = req.params && typeof req.params === 'object' && !Array.isArray(req.params) ? req.params : {}

    try {
      switch (req.method) {
        case 'initialize': {
          const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : ''
          const protocolVersion = (SUPPORTED_PROTOCOL_VERSIONS as readonly string[]).includes(requested)
            ? requested
            : DEFAULT_PROTOCOL_VERSION
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion,
              capabilities: {
                tools: { listChanged: false },
                resources: { subscribe: false, listChanged: false },
                prompts: { listChanged: false },
              },
              serverInfo: this.serverInfo,
              instructions:
                'cc-haha-skin local stdio MCP server (JSON-RPC 2.0, 100% local, zero API key uploads). Call get_cchaha_status to inspect live cc-haha readiness and Pillow cutout support; use get_asset_prompt for any of the 5 asset types (background, bespoke 9-slice border frame, custom animated particle sprite, sticker, pet) or list_design_options for built-ins -> build_theme_pack (supports remixFrom for incremental edits on existing themes, backgroundPath, frameImagePath + frameSlice, particleImagePath + particleHabit, stickerPaths, petImagePath, bubble, glow, radius, hex overrides & autoCutout) -> audit_theme_pack (up to 54 checks) -> repair_theme_pack -> install_theme_pack(activate=true) or apply_live_theme for instant live reload in cc-haha with renderVerified receipt & automatic rollback, tweak_cchaha_theme for conversational fine-tuning, and install_theme_pet for native cc-haha desktop pets.',
            },
          }
        }

        case 'ping':
          return { jsonrpc: '2.0', id, result: {} }

        case 'tools/list':
          return {
            jsonrpc: '2.0',
            id,
            result: {
              tools: [...this.#tools.values()].map(t => ({
                name: t.name,
                description: t.description,
                inputSchema: t.inputSchema,
                ...(t.annotations ? { annotations: t.annotations } : {}),
              })),
            },
          }

        case 'tools/call': {
          const name = typeof params.name === 'string' ? params.name : ''
          const tool = this.#tools.get(name)
          if (!tool) {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown tool: ${name}` } }
          }
          const rawArgs = params.arguments
          const toolArgs =
            rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {}
          try {
            const payload = await tool.handler(toolArgs)
            return {
              jsonrpc: '2.0',
              id,
              result: {
                content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }],
                structuredContent: payload,
              },
            }
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err)
            return {
              jsonrpc: '2.0',
              id,
              result: {
                isError: true,
                content: [{ type: 'text', text: message }],
              },
            }
          }
        }

        case 'resources/list':
          return {
            jsonrpc: '2.0',
            id,
            result: {
              resources: [...this.#resources.values()].map(r => ({
                uri: r.uri,
                name: r.name,
                description: r.description,
                mimeType: r.mimeType,
              })),
            },
          }

        case 'resources/read': {
          const uri = typeof params.uri === 'string' ? params.uri : ''
          const res = this.#resources.get(uri)
          if (!res) {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown resource: ${uri}` } }
          }
          const text = await res.read()
          return {
            jsonrpc: '2.0',
            id,
            result: {
              contents: [{ uri: res.uri, mimeType: res.mimeType, text }],
            },
          }
        }

        case 'prompts/list':
          return {
            jsonrpc: '2.0',
            id,
            result: {
              prompts: [...this.#prompts.values()].map(p => ({
                name: p.name,
                description: p.description,
                ...(p.arguments ? { arguments: p.arguments } : {}),
              })),
            },
          }

        case 'prompts/get': {
          const name = typeof params.name === 'string' ? params.name : ''
          const pr = this.#prompts.get(name)
          if (!pr) {
            return { jsonrpc: '2.0', id, error: { code: -32602, message: `Unknown prompt: ${name}` } }
          }
          const rawArgs = params.arguments && typeof params.arguments === 'object' && !Array.isArray(params.arguments)
            ? (params.arguments as Record<string, unknown>)
            : {}
          const strArgs: Record<string, string> = Object.create(null)
          for (const [k, v] of Object.entries(rawArgs)) if (typeof v === 'string') strArgs[k] = v
          return { jsonrpc: '2.0', id, result: pr.get(strArgs) }
        }

        default:
          return { jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${req.method}` } }
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32603, message: err instanceof Error ? err.message : String(err) },
      }
    }
  }
}

export function formatFramed(payload: JsonRpcResponse, mode: FramingMode): string {
  const json = JSON.stringify(payload)
  if (mode === 'content-length') {
    const bytes = Buffer.byteLength(json, 'utf8')
    return `Content-Length: ${bytes}\r\n\r\n${json}`
  }
  return json + '\n'
}

/**
 * Attach an McpServer to any Readable/Writable stdio pair.
 * Automatically detects whether the client speaks newline-delimited JSON (MCP spec default)
 * or Content-Length headers, and responds in the same framing.
 */
export function attachStdio(
  server: McpServer,
  input: Readable,
  output: Writable,
  onError?: (err: Error) => void,
): { close: () => void } {
  let buf: Buffer = Buffer.alloc(0)
  let detectedMode: FramingMode = 'line'
  let discardingLine = false
  let discardBytesRemaining = 0
  let pendingRequests = 0
  let chain = Promise.resolve()

  const dispatchError = (code: number, message: string, mode: FramingMode) => {
    if (onError) onError(new Error(message))
    const framed = formatFramed({ jsonrpc: '2.0', id: null, error: { code, message } }, mode)
    if (pendingRequests >= MAX_PENDING_REQUESTS) {
      output.write(framed)
      return
    }
    pendingRequests++
    chain = chain
      .then(() => {
        output.write(framed)
      })
      .catch(err => {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)))
      })
      .finally(() => {
        pendingRequests = Math.max(0, pendingRequests - 1)
      })
  }

  const dispatchRaw = (rawJson: string, mode: FramingMode) => {
    if (pendingRequests >= MAX_PENDING_REQUESTS) {
      let reqId: string | number | null = null
      let isNotification = false
      try {
        const preview = JSON.parse(rawJson) as Record<string, unknown>
        if (preview && typeof preview === 'object' && !Array.isArray(preview)) {
          if (preview.id === undefined || (typeof preview.method === 'string' && preview.method.startsWith('notifications/'))) {
            isNotification = true
          } else if (typeof preview.id === 'string' || typeof preview.id === 'number' || preview.id === null) {
            reqId = preview.id
          }
        }
      } catch {
        /* keep reqId = null */
      }
      const busyMsg = `Server busy: too many pending requests (max ${MAX_PENDING_REQUESTS})`
      if (onError) onError(new Error(busyMsg))
      if (!isNotification) {
        output.write(formatFramed({ jsonrpc: '2.0', id: reqId, error: { code: -32000, message: busyMsg } }, mode))
      }
      return
    }
    pendingRequests++
    chain = chain
      .then(async () => {
        let parsed: unknown
        try {
          parsed = JSON.parse(rawJson)
        } catch {
          output.write(formatFramed({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, mode))
          return
        }
        const reply = await server.handleMessage(parsed)
        if (reply) output.write(formatFramed(reply, mode))
      })
      .catch(err => {
        if (onError) onError(err instanceof Error ? err : new Error(String(err)))
      })
      .finally(() => {
        pendingRequests = Math.max(0, pendingRequests - 1)
      })
  }

  const sliceRest = (offset: number): Buffer => (offset >= buf.length ? Buffer.alloc(0) : buf.subarray(offset))

  const drain = () => {
    for (;;) {
      if (discardBytesRemaining > 0) {
        if (buf.length <= discardBytesRemaining) {
          discardBytesRemaining -= buf.length
          buf = Buffer.alloc(0)
          return
        }
        buf = sliceRest(discardBytesRemaining)
        discardBytesRemaining = 0
      }

      if (discardingLine) {
        const nl = buf.indexOf(0x0a)
        if (nl < 0) {
          buf = Buffer.alloc(0)
          return
        }
        buf = sliceRest(nl + 1)
        discardingLine = false
      }

      // Skip leading CR/LF/whitespace between messages
      let start = 0
      while (start < buf.length && (buf[start] === 0x20 || buf[start] === 0x09 || buf[start] === 0x0d || buf[start] === 0x0a)) {
        start++
      }
      if (start > 0) buf = sliceRest(start)
      if (buf.length === 0) return

      const head = buf.subarray(0, Math.min(buf.length, 128)).toString('ascii')
      if (MIME_HEADER_LINE.test(head)) {
        detectedMode = 'content-length'
        const crlfEnd = buf.indexOf('\r\n\r\n')
        const lfEnd = buf.indexOf('\n\n')
        let headerEnd = -1
        let sepLen = 0
        if (crlfEnd >= 0 && (lfEnd < 0 || crlfEnd < lfEnd)) {
          headerEnd = crlfEnd
          sepLen = 4
        } else if (lfEnd >= 0) {
          headerEnd = lfEnd
          sepLen = 2
        }
        if (headerEnd < 0) {
          if (buf.length > MAX_MESSAGE_BYTES) {
            buf = Buffer.alloc(0)
            dispatchError(-32600, `Message header exceeds maximum size (${MAX_MESSAGE_BYTES} bytes)`, 'content-length')
          }
          return
        }
        if (headerEnd > MAX_MESSAGE_BYTES) {
          buf = Buffer.alloc(0)
          dispatchError(-32600, `Message header exceeds maximum size (${MAX_MESSAGE_BYTES} bytes)`, 'content-length')
          return
        }
        const headerStr = buf.subarray(0, headerEnd).toString('ascii')
        const matches = [...headerStr.matchAll(/^Content-Length:\s*(\d+)\s*$/gim)]
        if (matches.length !== 1) {
          buf = sliceRest(headerEnd + sepLen)
          dispatchError(-32600, 'Invalid or missing Content-Length header', 'content-length')
          continue
        }
        const len = Number(matches[0][1])
        const bodyStart = headerEnd + sepLen
        if (!Number.isSafeInteger(len) || len < 0) {
          buf = Buffer.alloc(0)
          dispatchError(-32600, `Content-Length out of range (max ${MAX_MESSAGE_BYTES} bytes)`, 'content-length')
          return
        }
        if (len > MAX_MESSAGE_BYTES) {
          buf = sliceRest(bodyStart)
          discardBytesRemaining = len
          dispatchError(-32600, `Content-Length out of range (max ${MAX_MESSAGE_BYTES} bytes)`, 'content-length')
          continue
        }
        if (buf.length < bodyStart + len) return
        const body = buf.subarray(bodyStart, bodyStart + len).toString('utf8')
        buf = sliceRest(bodyStart + len)
        dispatchRaw(body, 'content-length')
      } else {
        const nl = buf.indexOf(0x0a)
        if (nl < 0) {
          if (buf.length > MAX_MESSAGE_BYTES) {
            buf = Buffer.alloc(0)
            discardingLine = true
            dispatchError(-32600, `Message exceeds maximum size (${MAX_MESSAGE_BYTES} bytes)`, 'line')
          }
          return
        }
        if (nl > MAX_MESSAGE_BYTES) {
          buf = sliceRest(nl + 1)
          dispatchError(-32600, `Message exceeds maximum size (${MAX_MESSAGE_BYTES} bytes)`, 'line')
          continue
        }
        const line = buf.subarray(0, nl).toString('utf8').trim()
        buf = sliceRest(nl + 1)
        if (line) {
          detectedMode = 'line'
          dispatchRaw(line, detectedMode)
        }
      }
    }
  }

  const onData = (chunk: Buffer | string) => {
    const b = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
    buf = buf.length ? Buffer.concat([buf, b]) : b
    drain()
  }

  input.on('data', onData)
  return {
    close: () => {
      input.off('data', onData)
    },
  }
}

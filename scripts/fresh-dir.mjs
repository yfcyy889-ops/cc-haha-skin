// An empty folder in place of whatever was there.
//
// On Windows a folder that was just deleted can linger for a moment while
// another program still has something in it open (an Explorer window, an
// editor, the search indexer, antivirus, a dev server that is still running).
// Creating it again during that moment fails with EEXIST or EPERM, which is
// what `rmSync` followed straight away by `mkdirSync` ran into. So this deletes,
// then creates the folder itself without `recursive` (so a folder that is still
// there is noticed rather than reused), and tries again for a while.
import fs from 'node:fs'
import path from 'node:path'

const LINGERING = new Set(['EEXIST', 'EPERM', 'EACCES', 'EBUSY', 'ENOTEMPTY'])
const sleepSync = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

/**
 * @param {string} dir
 * @param {{ fsApi?: typeof fs, sleep?: (ms: number) => void, waitMs?: number, stepMs?: number }} [options]
 */
export function freshDir(dir, { fsApi = fs, sleep = sleepSync, waitMs = 10_000, stepMs = 100 } = {}) {
  let last = null
  for (let waited = 0; ; waited += stepMs) {
    try {
      fsApi.rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
      fsApi.mkdirSync(path.dirname(dir), { recursive: true })
      fsApi.mkdirSync(dir)
      return
    } catch (error) {
      if (!LINGERING.has(error?.code)) throw error
      last = error
    }
    if (waited >= waitMs) {
      throw new Error(`${dir} 删不掉（${last.code}）。关掉打开着它的程序（资源管理器窗口、编辑器、还在运行的 npm run dev 或 npm run site），再试一次。`)
    }
    sleep(stepMs)
  }
}

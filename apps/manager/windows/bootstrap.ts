// Installed as <manager home>/start.ts. Protocol 1 stays independent of app/ so
// a queued update can replace app before main and its dependencies are imported.
import { appendFileSync, existsSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const home = dirname(fileURLToPath(import.meta.url))
const app = join(home, 'app')
let installer: typeof import('../src/update-install.ts') | null = null
let applied = false
function log(message: string) {
  try { mkdirSync(join(home, 'logs'), { recursive: true }); appendFileSync(join(home, 'logs/manager.log'), `${new Date().toISOString()} ${message}\n`) } catch { /* logging must not prevent startup */ }
}
try {
  // If installation stopped after moving app aside, the complete old app is
  // still usable. Its installer validates the lock before restoring it.
  const installerApp = existsSync(app) ? app : join(home, 'app.previous')
  installer = await import(pathToFileURL(join(installerApp, 'apps/manager/src/update-install.ts')).href)
  let busy = false
  try {
    const outcome = await installer!.applyPendingUpdate(home)
    applied = outcome === 'applied'
    busy = outcome === 'busy' && !installer!.managerIsRunning(home)
  } catch (error) {
    // Installation errors restore app before throwing, so the old app can run.
    log(`update not installed: ${error instanceof Error ? error.message : 'failed'}`)
  }
  if (busy) throw new Error('An update is being installed; try starting again shortly.')
  // A fresh process must load the new app. Importing main here would reuse the
  // old installer's cached update-package/engine modules after app was moved.
  const startedAt = Date.now()
  const { code, signal } = await new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve, reject) => {
    const child = spawn(process.execPath, [join(app, 'apps/manager/src/run.ts'), ...process.argv.slice(2)], { stdio: 'inherit', windowsHide: true })
    child.once('error', reject)
    child.once('exit', (exitCode, exitSignal) => resolve({ code: exitCode, signal: exitSignal }))
  })
  const elapsedMs = Date.now() - startedAt
  // Only roll back on an actual startup failure (numeric exit code 1 without signal within the startup grace window),
  // never on OS shutdown, Task Manager/signal termination (code === null), or long-running sessions.
  if (installer!.shouldRollbackAfterExit({ applied, code, signal, elapsedMs })) {
    installer!.restorePreviousUpdate(home)
    log(`update rolled back after startup failure (exit ${code} after ${elapsedMs}ms); start again to use the previous version`)
  }
  process.exitCode = code ?? (signal ? 1 : 0)
} catch (error) {
  if (applied) { try { installer?.restorePreviousUpdate(home); log('update rolled back; start again to use the previous version') } catch { log('update recovery failed; run setup again') } }
  log(`startup failed: ${error instanceof Error ? error.message : 'unknown error'}`)
  process.exitCode = 1
}
setTimeout(() => process.exit(process.exitCode ?? 0), 200)

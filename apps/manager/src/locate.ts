import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'

/**
 * Where cc-haha is installed. When the manager runs on cc-haha's own runtime
 * (ELECTRON_RUN_AS_NODE, as the Windows launcher starts it) the answer is the
 * runtime itself; otherwise the usual install places are tried.
 */

const EXE_NAMES = {
  win32: 'Claude Code Haha.exe',
  darwin: 'Claude Code Haha',
  linux: 'claude-code-desktop',
} as const

export function isCcHahaExecutable(path: string, platform: NodeJS.Platform = process.platform): boolean {
  const name = basename(path)
  if (platform === 'win32') return name.toLowerCase() === EXE_NAMES.win32.toLowerCase()
  if (platform === 'darwin') return name === EXE_NAMES.darwin
  return name === EXE_NAMES.linux || name.toLowerCase().startsWith('claude-code-haha')
}

/** Folders to look in, most likely first. */
export function candidatePaths(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string[] {
  if (platform === 'win32') {
    const roots = [
      env.LOCALAPPDATA && join(env.LOCALAPPDATA, 'Programs'),
      env.ProgramFiles,
      env['ProgramFiles(x86)'],
      env.ProgramW6432,
    ].filter((x): x is string => Boolean(x))
    return roots.map(r => join(r, 'Claude Code Haha', EXE_NAMES.win32))
  }
  if (platform === 'darwin') {
    return ['/Applications', join(homedir(), 'Applications')].map(r => join(r, 'Claude Code Haha.app', 'Contents', 'MacOS', EXE_NAMES.darwin))
  }
  return ['/opt/Claude Code Haha/claude-code-desktop', '/usr/lib/claude-code-desktop/claude-code-desktop', '/usr/bin/claude-code-desktop']
}

/** InstallLocation values of "Claude Code Haha" entries under the Windows uninstall keys. */
export function parseRegQuery(output: string): string[] {
  const found: string[] = []
  let inHaha = false
  for (const line of output.split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) { inHaha = false; continue }
    const m = /^\s+(\S+)\s+REG_\w+\s+(.*)$/.exec(line)
    if (!m) continue
    if (m[1] === 'DisplayName') inHaha = /^Claude Code Haha\b/i.test(m[2].trim())
    if (inHaha && m[1] === 'InstallLocation' && m[2].trim()) found.push(m[2].trim().replace(/^"|"$/g, ''))
  }
  return found
}

function fromRegistry(): string[] {
  const out: string[] = []
  const regExe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe')
  for (const hive of ['HKCU', 'HKLM']) {
    try {
      const text = execFileSync(regExe, ['query', `${hive}\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall`, '/s', '/f', 'Claude Code Haha', '/d'], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      // The search lists matching keys; ask each one for its values.
      for (const key of text.split(/\r?\n/).filter(l => /^HKEY_/i.test(l))) {
        try {
          const values = execFileSync(regExe, ['query', key], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
          out.push(...parseRegQuery(`${key}\n${values}`).map(dir => join(dir, EXE_NAMES.win32)))
        } catch { /* key vanished */ }
      }
    } catch { /* nothing under this hive */ }
  }
  return out
}

function hasEnvFlag(env: NodeJS.ProcessEnv, name: string, platform: NodeJS.Platform): boolean {
  if (platform !== 'win32') return Boolean(env[name])
  const target = name.toLowerCase()
  for (const key of Object.keys(env)) {
    if (key.toLowerCase() === target && env[key]) return true
  }
  return false
}

export function locateCcHaha(opts: { explicit?: string | null; env?: NodeJS.ProcessEnv; platform?: NodeJS.Platform; execPath?: string } = {}): string | null {
  const env = opts.env ?? process.env
  const platform = opts.platform ?? process.platform
  if (opts.explicit) return existsSync(opts.explicit) ? opts.explicit : null
  const execPath = opts.execPath ?? process.execPath
  if (hasEnvFlag(env, 'ELECTRON_RUN_AS_NODE', platform) && isCcHahaExecutable(execPath, platform)) return execPath
  const list = [...candidatePaths(env, platform), ...(platform === 'win32' ? fromRegistry() : [])]
  return list.find(p => existsSync(p)) ?? null
}

// Exercise Windows PowerShell 5.1, the launcher compiler and real .lnk files.
// Only the known-folder lookups, registry discovery and dialog responses are fixtures.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'

const root = join(import.meta.dirname, '../..')

function isolatedScript(path) {
  let source = readFileSync(path, 'utf8')
  for (const folder of ['Desktop', 'Programs']) {
    const lookup = "[Environment]::GetFolderPath('" + folder + "')"
    assert.ok(source.includes(lookup), path + ' ' + folder)
    source = source.replaceAll(lookup, '$env:Fixture' + folder)
  }
  const registerFn = /function Register-Protocol\(\[string\]\$launcherPath\) \{[\s\S]*?\r?\n\}/
  if (registerFn.test(source)) {
    assert.match(source, /HKCU:\\Software\\Classes\\cc-haha-skin/)
    assert.match(source, /'URL Protocol'/)
    assert.match(source, /shell\\open\\command/)
    assert.match(source, /"\{0\}" --protocol-uri "%1"/)
    source = source.replace(registerFn, `function Register-Protocol([string]$launcherPath) {
  Set-Content -LiteralPath $env:FixtureProtocol -Encoding UTF8 -Value ('"{0}" --protocol-uri "%1"' -f $launcherPath)
}`)
  }
  const unregisterFn = /function Unregister-Protocol \{[\s\S]*?\r?\n\}/
  if (unregisterFn.test(source)) {
    assert.match(source, /HKCU:\\Software\\Classes\\cc-haha-skin/)
    source = source.replace(unregisterFn, `function Unregister-Protocol {
  Remove-Item -Force -ErrorAction SilentlyContinue -LiteralPath $env:FixtureProtocol
}`)
  }
  source = source.replaceAll('HKCU:\\Software\\', 'Z:\\unused\\').replaceAll('HKLM:\\Software\\', 'Z:\\unused\\')
  const dialog = /\[System\.Windows\.Forms\.MessageBox\]::Show\([^\r\n]*?\)(?=\s*(?:\}|\r?$))/gm
  assert.equal(source.match(dialog)?.length, 1)
  source = source.replace(dialog, "(FixtureAnswer $en)")
  const helper = `function FixtureAnswer([string]$message) {
    Add-Content -LiteralPath $env:FixtureDialogs -Encoding UTF8 -Value $message
    if ($message.StartsWith('Keep the themes')) { return $env:FixtureKeep }
    return 'Yes'
  }
`
  source = source.replace('$ErrorActionPreference =', helper + '$ErrorActionPreference =')
  assert.doesNotMatch(source, /GetFolderPath|MessageBox\]::Show|HK(?:CU|LM):/i)
  writeFileSync(path, source)
}

test('install, running-app refusal, reinstall and both uninstall choices in isolated Windows folders',
  { skip: process.platform !== 'win32', timeout: 120_000 }, async t => {
    const fixture = mkdtempSync(join(tmpdir(), 'cc-haha 安装 '))
    t.after(() => rmSync(fixture, { recursive: true, force: true }))
    const env = { ...process.env, LOCALAPPDATA: join(fixture, '本地 数据'),
      ProgramFiles: join(fixture, '程序 文件'), 'ProgramFiles(x86)': join(fixture, '程序 x86'),
      FixtureDesktop: join(fixture, '桌面'), FixturePrograms: join(fixture, '开始 菜单'),
      FixtureDialogs: join(fixture, 'dialogs.txt'), FixtureProtocol: join(fixture, 'protocol.txt'), FixtureKeep: 'Yes' }
    for (const folder of [env.LOCALAPPDATA, env.ProgramFiles, env.FixtureDesktop, env.FixturePrograms]) {
      mkdirSync(folder, { recursive: true })
    }
    const host = join(env.LOCALAPPDATA, 'Programs', 'Claude Code Haha', 'Claude Code Haha.exe')
    mkdirSync(dirname(host), { recursive: true })
    const repo = join(fixture, '解压的 主题包')
    for (const path of ['apps/manager/windows', 'apps/manager/src', 'apps/manager/version.json',
      'apps/mcp/src', 'apps/mcp/README.md',
      'packages/engine/src', 'themes', 'apps/web/data/official.json', 'cc-haha-skin-setup.cmd']) {
      cpSync(join(root, path), join(repo, path), { recursive: true })
    }
    const setup = join(repo, 'apps/manager/windows/install.ps1')
    const ps = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe')
    const run = (args, opts = {}) => execFileSync(ps, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-STA', ...args], { env, windowsHide: true, encoding: 'utf8', timeout: 25000, ...opts })
    // Verify unmodified install.ps1 and uninstall.ps1 parse with zero PowerShell syntax errors.
    for (const scriptPath of [setup, join(repo, 'apps/manager/windows/uninstall.ps1')]) {
      env.FixtureParse = scriptPath
      const parseErrs = run(['-Command', "$e=$null; [void][System.Management.Automation.Language.Parser]::ParseFile($env:FixtureParse, [ref]$null, [ref]$e); $e.Count"]).trim()
      assert.equal(parseErrs, '0', scriptPath)
    }
    isolatedScript(setup)
    isolatedScript(join(repo, 'apps/manager/windows/uninstall.ps1'))
    const manager = join(env.LOCALAPPDATA, 'cc-haha-skin')
    const launcher = join(manager, 'cc-haha-skin.exe')
    const mcpCmd = join(manager, 'cc-haha-skin-mcp.cmd')
    const install = () => run(['-File', setup, '-Quiet'])
    const uninstall = (opts = {}) => run(['-File', join(manager, 'uninstall.ps1')], opts)
    env.FixtureHost = host
    run(['-Command', "Add-Type -TypeDefinition 'public class TestHost { public static void Main() { System.Threading.Thread.Sleep(90000); } }' -OutputType ConsoleApplication -OutputAssembly $env:FixtureHost"])
    const original = readFileSync(host)
    const hostProcess = spawn(host, [], { windowsHide: true, stdio: 'ignore' })
    const exited = once(hostProcess, 'exit')
    try {
      await once(hostProcess, 'spawn')
      let refusal
      try { install() } catch (error) { refusal = error.status }
      assert.equal(refusal, 1, readFileSync(join(manager, 'logs/install.log'), 'utf8'))
      assert.equal(existsSync(launcher), false)
      assert.match(readFileSync(join(manager, 'logs/install.log'), 'utf8'), /running/i)
      assert.match(readFileSync(env.FixtureDialogs, 'utf8'), /install\.log/)
    } finally {
      hostProcess.kill()
      await exited
    }
    execFileSync(process.env.ComSpec, ['/d', '/c', 'cc-haha-skin-setup.cmd', '-Quiet'],
      { cwd: repo, env, windowsHide: true, timeout: 25000 })
    assert.ok(existsSync(launcher))
    assert.ok(existsSync(mcpCmd))
    assert.ok(existsSync(join(manager, 'app/apps/mcp/src/cli.ts')))
    assert.match(readFileSync(mcpCmd, 'utf8'), /set "NODE_OPTIONS="/)
    assert.match(readFileSync(mcpCmd, 'utf8'), /ELECTRON_RUN_AS_NODE=1/)
    assert.equal(readFileSync(env.FixtureProtocol, 'utf8').trim(), `"${launcher}" --protocol-uri "%1"`)
    const readShortcut = (folder, target, expectedWorkDir) => {
      env.FixtureLinkFolder = folder
      env.FixtureTarget = target
      env.FixtureWorkDir = expectedWorkDir || ''
      const out = run(['-Command', [
        "$s=New-Object -ComObject WScript.Shell",
        "$links=@(Get-ChildItem -LiteralPath $env:FixtureLinkFolder -Filter *.lnk | ForEach-Object { $s.CreateShortcut($_.FullName) } | Where-Object { $_.TargetPath -eq $env:FixtureTarget })",
        "$wdOk = ($links.Count -eq 1) -and ([string]::IsNullOrEmpty($env:FixtureWorkDir) -or ($links[0].WorkingDirectory -ieq $env:FixtureWorkDir))",
        "'{0}|{1}' -f $links.Count, $wdOk",
      ].join('; ')]).trim()
      assert.equal(out, '1|True', `shortcut TargetPath/WorkingDirectory for ${target}`)
    }
    const menu = join(env.FixturePrograms, 'cc-haha-skin')
    readShortcut(env.FixtureDesktop, launcher, manager)
    readShortcut(menu, launcher, manager)
    readShortcut(menu, ps, env.LOCALAPPDATA)
    const saved = join(manager, 'themes/导入的 主题.json')
    mkdirSync(dirname(saved), { recursive: true })
    writeFileSync(saved, 'retained theme')
    const settings = join(manager, 'settings.json')
    writeFileSync(settings, '{"lang":"zh"}')
    writeFileSync(join(manager, 'manager.lock'), '{"v":1,"pid":999999,"token":"abc","startedAt":1}\n')
    writeFileSync(join(manager, 'manager.lock.reclaim'), '999999:abc\n')
    writeFileSync(join(manager, 'manager.pid'), String(process.pid))
    assert.throws(install, { status: 1 })
    assert.ok(existsSync(launcher))
    rmSync(join(manager, 'manager.pid'))

    // Reparse-point safety: when the host allows creating an NTFS junction inside app/ pointing outside,
    // verify Remove-TreeSafe unlinks only the junction without deleting target contents.
    const externalDir = join(fixture, 'external-sentinel')
    mkdirSync(externalDir, { recursive: true })
    const externalFile = join(externalDir, 'keep.txt')
    writeFileSync(externalFile, 'must survive')
    const junctionInsideApp = join(manager, 'app', 'linked-external')
    let junctionCreated = false
    try {
      symlinkSync(externalDir, junctionInsideApp, 'junction')
      junctionCreated = true
    } catch (err) {
      if (!err || (err.code !== 'EPERM' && err.code !== 'EACCES')) throw err
    }

    // Uninstall must refuse while Claude Code Haha.exe is running.
    const hostProcess2 = spawn(host, [], { windowsHide: true, stdio: 'ignore' })
    const exited2 = once(hostProcess2, 'exit')
    try {
      await once(hostProcess2, 'spawn')
      assert.throws(uninstall, { status: 1 })
      assert.ok(existsSync(launcher), 'uninstall must not remove files while cc-haha is running')
    } finally {
      hostProcess2.kill()
      await exited2
    }

    uninstall()
    assert.equal(existsSync(menu), false)
    assert.equal(existsSync(launcher), false)
    assert.equal(existsSync(mcpCmd), false)
    assert.equal(existsSync(env.FixtureProtocol), false)
    assert.equal(existsSync(join(manager, 'manager.lock')), false, 'uninstall must clean manager.lock')
    assert.equal(existsSync(join(manager, 'manager.lock.reclaim')), false, 'uninstall must clean manager.lock.reclaim')
    if (junctionCreated) {
      assert.equal(existsSync(junctionInsideApp), false, 'junction inside app/ must be unlinked')
      assert.equal(readFileSync(externalFile, 'utf8'), 'must survive', 'NTFS junction target must never be deleted')
    }
    assert.equal(readFileSync(saved, 'utf8'), 'retained theme')
    assert.equal(readFileSync(settings, 'utf8'), '{"lang":"zh"}')
    install()
    assert.equal(readFileSync(env.FixtureProtocol, 'utf8').trim(), `"${launcher}" --protocol-uri "%1"`)
    // Create a ReadOnly subdirectory and ReadOnly file inside the install home, and start full uninstall
    // with process CWD inside the install home to verify CWD escape + ReadOnly directory/file removal.
    const roDir = join(manager, 'readonly-subdir')
    const roFile = join(roDir, 'locked.txt')
    mkdirSync(roDir, { recursive: true })
    writeFileSync(roFile, 'readonly-content')
    env.FixtureRoDir = roDir
    env.FixtureRoFile = roFile
    run(['-Command', [
      '[IO.File]::SetAttributes($env:FixtureRoFile, ([IO.File]::GetAttributes($env:FixtureRoFile) -bor [IO.FileAttributes]::ReadOnly))',
      '[IO.File]::SetAttributes($env:FixtureRoDir, ([IO.File]::GetAttributes($env:FixtureRoDir) -bor [IO.FileAttributes]::ReadOnly))',
    ].join('; ')])
    env.FixtureKeep = 'No'
    uninstall({ cwd: manager })
    assert.equal(existsSync(env.FixtureProtocol), false)
    assert.equal(existsSync(manager), false)
    assert.equal(existsSync(menu), false)
    assert.equal(run(['-Command', '@(Get-ChildItem -LiteralPath $env:FixtureDesktop -Filter *.lnk).Count']).trim(), '0')
    assert.deepEqual(readFileSync(host), original)
  })

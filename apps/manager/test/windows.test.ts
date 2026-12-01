// The Windows install files, checked from here: encodings Windows PowerShell 5.1
// needs, paths the installer copies, and — when PowerShell is available
// (PWSH=/path/to/pwsh) — that the scripts parse and the launcher compiles.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'

const ROOT = join(import.meta.dirname, '..', '..', '..')
const WIN = join(ROOT, 'apps', 'manager', 'windows')
const WIN_PS = process.platform === 'win32'
  ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  : null
const PWSH = process.env.PWSH && existsSync(process.env.PWSH)
  ? process.env.PWSH
  : (WIN_PS && existsSync(WIN_PS) ? WIN_PS : null)

describe('Windows install files', () => {
  it('saves the PowerShell scripts as UTF-8 with a BOM (5.1 reads others in the ANSI code page)', () => {
    for (const f of ['install.ps1', 'uninstall.ps1', 'register-cchaha-mcp.ps1']) {
      const bytes = readFileSync(join(WIN, f))
      assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], f)
    }
  })

  it('keeps the setup .cmd plain ASCII and pointing at the installer', () => {
    const cmd = readFileSync(join(ROOT, 'cc-haha-skin-setup.cmd'))
    assert.ok([...cmd].every(b => b < 0x80), 'ASCII only')
    const text = cmd.toString()
    assert.match(text, /apps\\manager\\windows\\install\.ps1/)
    assert.match(text, /-ExecutionPolicy Bypass -STA/)
  })

  it('copies files that exist, and starts the manager through run.ts', () => {
    const install = readFileSync(join(WIN, 'install.ps1'), 'utf8')
    for (const m of install.matchAll(/@\('([^']+)', '[^']+'\)/g)) assert.ok(existsSync(join(ROOT, ...m[1].split('\\'))), m[1])
    for (const f of ['launcher.cs', 'uninstall.ps1']) assert.ok(install.includes(`'${f}'`) && existsSync(join(WIN, f)), f)
    assert.match(install, /"\{0\}" --protocol-uri "%1"/, 'protocol registration uses explicit --protocol-uri flag')
    assert.match(install, /setlocal disabledelayedexpansion/, 'cc-haha-skin-mcp.cmd disables delayed expansion')
    assert.match(install, /set `"NODE_OPTIONS=`"/, 'cc-haha-skin-mcp.cmd clears NODE_OPTIONS')
    assert.match(install, /function Remove-TreeSafe/, 'install.ps1 includes reparse-point-safe delete helper')
    assert.match(install, /function Clear-UnsafeTargetFile/, 'install.ps1 clears reparse points before writing top-level files')
    assert.match(install, /\$PlacedLauncher\s*=\s*\$true/, 'install.ps1 tracks staged launcher placement for symmetric rollback')
    assert.match(install, /\$MovedLauncher -and \(Test-Path -LiteralPath \$LauncherBackup\)/, 'install.ps1 restores backed-up launcher when app swap fails')
    const uninstall = readFileSync(join(WIN, 'uninstall.ps1'), 'utf8')
    assert.match(uninstall, /function Remove-TreeSafe/, 'uninstall.ps1 includes reparse-point-safe delete helper')
    assert.match(uninstall, /register-cchaha-mcp\.ps1[\s\S]*-Unregister/, 'uninstall.ps1 best-effort unregisters MCP before cleanup')
    for (const artifact of ['register-cchaha-mcp.ps1', 'live-status.json', 'mcp-commands', 'mcp-receipts']) {
      assert.ok(uninstall.includes(`'${artifact}'`), `uninstall.ps1 cleans ${artifact}`)
    }
    assert.match(uninstall, /manager\.lock\*/, 'uninstall.ps1 cleans manager.lock*')
    const launcher = readFileSync(join(WIN, 'launcher.cs'), 'utf8')
    assert.match(launcher, /"run\.ts"/)
    assert.match(launcher, /SpecialFolder\.Windows/, 'launcher resolves explorer.exe via Windows directory')
    assert.ok(existsSync(join(ROOT, 'apps', 'manager', 'src', 'run.ts')))
    // C# 5 (what .NET Framework's compiler takes): no interpolated strings or null-conditional operators.
    assert.ok(!/\$"/.test(launcher) && !/\?\./.test(launcher), 'C# 5 only')
  })

  it('parses, and the launcher compiles', { skip: PWSH ? false : 'set PWSH to a PowerShell executable to run' }, () => {
    for (const f of ['install.ps1', 'uninstall.ps1', 'register-cchaha-mcp.ps1']) {
      const out = execFileSync(PWSH!, ['-NoProfile', '-c', `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $e=$null; [System.Management.Automation.Language.Parser]::ParseFile('${join(WIN, f)}', [ref]$null, [ref]$e) | Out-Null; if ($e) { $e | % { $_.ToString() } } else { 'ok' }`], { encoding: 'utf8' }).trim()
      assert.equal(out, 'ok', f)
    }
    const out = execFileSync(PWSH!, ['-NoProfile', '-c', `[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${join(WIN, 'launcher.cs')}') -Language CSharp; [CcHahaSkinLauncher]::Arguments('C:\\Users\\张三\\x\\run.ts', 'C:\\Users\\张三\\x', @('D:\\my project', 'say "hi"'))`], { encoding: 'utf8' }).trim()
    assert.equal(out, 'C:\\Users\\张三\\x\\run.ts --data-dir C:\\Users\\张三\\x -- "D:\\my project" "say \\"hi\\""')

    // Verify strict --protocol-uri validation (quote breakout, extra args, whitespace, control chars, bad scheme).
    const protoChecks = execFileSync(PWSH!, ['-NoProfile', '-c', `Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${join(WIN, 'launcher.cs')}') -Language CSharp;
      $err = $null;
      $ok = [CcHahaSkinLauncher]::NormalizeLaunchArgs([string[]]@('--protocol-uri', 'cc-haha-skin://install?id=official-dawn&v=1.7.0'), [ref]$err);
      $extra = [CcHahaSkinLauncher]::NormalizeLaunchArgs([string[]]@('--protocol-uri', 'cc-haha-skin://install?id=official-dawn', '--gpu-launcher=calc'), [ref]$err);
      $quote = [CcHahaSkinLauncher]::NormalizeLaunchArgs([string[]]@('--protocol-uri', 'cc-haha-skin://install?id=x" --no-sandbox'), [ref]$err);
      $space = [CcHahaSkinLauncher]::NormalizeLaunchArgs([string[]]@('--protocol-uri', 'cc-haha-skin://install?id=x y'), [ref]$err);
      $ctrl = [CcHahaSkinLauncher]::NormalizeLaunchArgs([string[]]@('--protocol-uri', ("cc-haha-skin://install?id=x" + [char]0x0a)), [ref]$err);
      $scheme = [CcHahaSkinLauncher]::NormalizeLaunchArgs([string[]]@('--protocol-uri', 'https://evil.example/a'), [ref]$err);
      $missing = [CcHahaSkinLauncher]::NormalizeLaunchArgs([string[]]@('--protocol-uri'), [ref]$err);
      @([CcHahaSkinLauncher]::Arguments('run.ts', 'home', $ok), ($null -eq $extra), ($null -eq $quote), ($null -eq $space), ($null -eq $ctrl), ($null -eq $scheme), ($null -eq $missing)) -join '|'`], { encoding: 'utf8' }).trim()
    assert.equal(protoChecks, 'run.ts --data-dir home -- --protocol-uri cc-haha-skin://install?id=official-dawn&v=1.7.0|True|True|True|True|True|True')
    const proxyChecks = execFileSync(PWSH!, ['-NoProfile', '-c', `Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${join(WIN, 'launcher.cs')}') -Language CSharp; @(
      [CcHahaSkinLauncher]::LauncherCapability,
      [CcHahaSkinLauncher]::ParseProxyUrl('127.0.0.1:19828', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('[::1]:8080', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('http=127.0.0.1:7890;https=https://secure.proxy:8443;ftp=127.0.0.1:21', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('http=127.0.0.1:7890;https=https://secure.proxy:8443;ftp=127.0.0.1:21', $false),
      [CcHahaSkinLauncher]::ParseProxyUrl('ftp://proxy.example:21', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('ftp://proxy.example:21', $false),
      [CcHahaSkinLauncher]::ParseProxyUrl('socks5://127.0.0.1:1080', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('socks=127.0.0.1:1080', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('file:///etc/passwd', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('127.0.0.1:99999', $true),
      [CcHahaSkinLauncher]::ParseProxyUrl('127.0.0.1:8080/path', $true),
      [CcHahaSkinLauncher]::ConvertProxyOverride('localhost;127.*;<local>')
    ) -join '|'`], { encoding: 'utf8' }).trim()
    assert.equal(proxyChecks, 'proxy-v2|http://127.0.0.1:19828|http://[::1]:8080|https://secure.proxy:8443|http://127.0.0.1:7890||||||||localhost,127.*,localhost,127.0.0.1,::1')

    // Verify ApplyProxySettings without touching host Windows registry:
    // 1) respects explicit user proxy env vars (never overwrites or marks them for stripping)
    // 2) skips injection on PAC-only (ProxyEnable=0) boundary
    const applyChecks = execFileSync(PWSH!, ['-NoProfile', '-c', `Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${join(WIN, 'launcher.cs')}') -Language CSharp;
      $e1 = New-Object System.Collections.Specialized.StringDictionary;
      $e1['HTTPS_PROXY'] = 'http://user-proxy:8000';
      $inj1 = [CcHahaSkinLauncher]::ApplyProxySettings($e1, 1, 'http=127.0.0.1:7890;https=127.0.0.1:7891', 'localhost;<local>');
      $e2 = New-Object System.Collections.Specialized.StringDictionary;
      $inj2 = [CcHahaSkinLauncher]::ApplyProxySettings($e2, 0, '127.0.0.1:19828', '<local>');
      @($e1['HTTPS_PROXY'], $e1['HTTP_PROXY'], $inj1, $e2['HTTPS_PROXY'], $inj2) -join '|'`], { encoding: 'utf8' }).trim()
    assert.equal(applyChecks, 'http://user-proxy:8000|http://127.0.0.1:7890|HTTP_PROXY,NO_PROXY,NODE_USE_ENV_PROXY||')
  })

  it('register-cchaha-mcp.ps1 handles case-variant & empty keys losslessly on Windows PS 5.1, leaks zero secrets, and enforces path/reparse guards', {
    skip: process.platform !== 'win32' || !PWSH ? 'Windows PowerShell 5.1 required' : false,
  }, () => {
    const tmp = mkdtempSync(join(tmpdir(), 'cc-haha-reg-ps51-'))
    try {
      const script = join(WIN, 'register-cchaha-mcp.ps1')
      const cmdPath = join(tmp, 'cc-haha-skin-mcp.cmd')
      writeFileSync(cmdPath, '@echo off\r\n')

      // 1. Lossless roundtrip on JSON that crashes PS 5.1 ConvertFrom-Json (case-variant keys + empty key + &/<> + secrets).
      const cfgPath = join(tmp, '.claude.json')
      const original = {
        projects: {
          'C:\\Work': { trust: true },
          'c:\\work': { trust: false },
        },
        '': 1,
        otherSecret: 'do-not-leak',
        url: 'https://example.test/a&b<c>d',
        mcpServers: {
          existingTool: { command: 'C:\\Tools\\other.exe', args: ['--token', 'super-secret-token'] },
        },
      }
      writeFileSync(cfgPath, JSON.stringify(original, null, 2) + '\n', 'utf8')

      const runReg = (args: string[]) => execFileSync(
        PWSH!,
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, ...args],
        { encoding: 'utf8', windowsHide: true, timeout: 20_000, stdio: ['ignore', 'pipe', 'pipe'] },
      )

      const regOut = runReg(['-ClaudeConfigPath', cfgPath, '-McpCmdPath', cmdPath])
      assert.match(regOut, /Registered mcpServers\['cc-haha-skin'\]/)
      assert.doesNotMatch(regOut, /do-not-leak|super-secret-token|otherSecret|existingTool/)

      const afterRegRaw = readFileSync(cfgPath, 'utf8')
      assert.doesNotMatch(afterRegRaw, /\\u0026/, 'must not mangle & into \\u0026')
      assert.notEqual(afterRegRaw.charCodeAt(0), 0xfeff, 'must write UTF-8 without BOM')
      const afterReg = JSON.parse(afterRegRaw) as typeof original & { mcpServers: Record<string, { command: string; args: string[] }> }
      assert.deepEqual(afterReg.projects['C:\\Work'], { trust: true })
      assert.deepEqual(afterReg.projects['c:\\work'], { trust: false })
      assert.equal(afterReg[''], 1)
      assert.equal(afterReg.otherSecret, 'do-not-leak')
      assert.equal(afterReg.url, 'https://example.test/a&b<c>d')
      assert.deepEqual(afterReg.mcpServers.existingTool, original.mcpServers.existingTool)
      assert.deepEqual(afterReg.mcpServers['cc-haha-skin'], { command: cmdPath, args: [] })
      assert.equal(existsSync(cfgPath + '.bak'), true, 'one-time .bak backup created')

      // 2. Idempotent second run reports Already registered without modifying config.
      const regAgain = runReg(['-ClaudeConfigPath', cfgPath, '-McpCmdPath', cmdPath])
      assert.match(regAgain, /Already registered/)
      assert.doesNotMatch(regAgain, /do-not-leak|super-secret-token/)

      // 3. -Unregister with non-matching -McpCmdPath leaves entry untouched.
      const otherCmd = join(tmp, 'other-launcher.cmd')
      const mismatchOut = runReg(['-Unregister', '-ClaudeConfigPath', cfgPath, '-McpCmdPath', otherCmd])
      assert.match(mismatchOut, /different launcher/)
      assert.ok(JSON.parse(readFileSync(cfgPath, 'utf8')).mcpServers['cc-haha-skin'])

      // 4. Clean -Unregister removes ONLY cc-haha-skin while preserving all case-variant, empty, and secret keys.
      const unregOut = runReg(['-Unregister', '-ClaudeConfigPath', cfgPath])
      assert.match(unregOut, /Unregistered mcpServers\['cc-haha-skin'\]/)
      assert.doesNotMatch(unregOut, /do-not-leak|super-secret-token|otherSecret|existingTool/)
      const afterUnreg = JSON.parse(readFileSync(cfgPath, 'utf8')) as typeof original & { mcpServers: Record<string, unknown> }
      assert.equal('cc-haha-skin' in afterUnreg.mcpServers, false)
      assert.deepEqual(afterUnreg.projects['C:\\Work'], { trust: true })
      assert.deepEqual(afterUnreg.projects['c:\\work'], { trust: false })
      assert.equal(afterUnreg[''], 1)
      assert.equal(afterUnreg.otherSecret, 'do-not-leak')
      assert.equal(afterUnreg.url, 'https://example.test/a&b<c>d')
      assert.deepEqual(afterUnreg.mcpServers.existingTool, original.mcpServers.existingTool)

      // 5. Literal bracket directory creation works via [System.IO.Directory]::CreateDirectory (no wildcard bug).
      const bracketCfg = join(tmp, 'dir[1]', '.claude.json')
      const bracketOut = runReg(['-ClaudeConfigPath', bracketCfg, '-McpCmdPath', cmdPath])
      assert.match(bracketOut, /Registered/)
      assert.equal(existsSync(bracketCfg), true)

      // 6. Negative security guards: ADS colon, reserved Windows device names, Claude Code Haha root, malformed JSON zero-leak, and junction ancestor.
      const expectFail = (args: string[], pattern: RegExp, forbiddenPattern?: RegExp) => {
        let failed = false
        try {
          runReg(args)
        } catch (err) {
          failed = true
          const e = err as { stdout?: string; stderr?: string; message?: string }
          const combined = `${e.stdout ?? ''}\n${e.stderr ?? ''}\n${e.message ?? ''}`
          assert.match(combined, pattern)
          if (forbiddenPattern) assert.doesNotMatch(combined, forbiddenPattern)
        }
        assert.equal(failed, true, `expected failure for args: ${args.join(' ')}`)
      }

      expectFail(['-ClaudeConfigPath', `${cfgPath}:evil.json`, '-McpCmdPath', cmdPath], /Alternate Data Stream|colon/i)
      expectFail(['-ClaudeConfigPath', join(tmp, 'CON.json'), '-McpCmdPath', cmdPath], /reserved device/i)
      expectFail(['-ClaudeConfigPath', join(tmp, 'NUL'), '-McpCmdPath', cmdPath], /reserved device/i)
      expectFail(['-ClaudeConfigPath', join(tmp, 'COM1', '.claude.json'), '-McpCmdPath', cmdPath], /reserved device/i)
      expectFail(['-ClaudeConfigPath', 'C:\\Program Files\\Claude Code Haha\\evil.json', '-McpCmdPath', cmdPath], /Claude Code Haha/i)

      const brokenSecretCfg = join(tmp, 'broken.json')
      writeFileSync(brokenSecretCfg, '{"secretToken": "LEAK_NEVER_999", broken', 'utf8')
      expectFail(['-ClaudeConfigPath', brokenSecretCfg, '-McpCmdPath', cmdPath], /Failed to parse existing JSON/i, /LEAK_NEVER_999/)

      // Junction ancestor and junction .bak rejected cleanly
      const realSub = join(tmp, 'real-sub')
      const linkSub = join(tmp, 'link-sub')
      mkdirSync(realSub, { recursive: true })
      let createdJunction = false
      try {
        symlinkSync(realSub, linkSub, 'junction')
        createdJunction = true
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code !== 'EPERM' && (err as NodeJS.ErrnoException)?.code !== 'EACCES') throw err
      }
      if (createdJunction) {
        expectFail(['-ClaudeConfigPath', join(linkSub, '.claude.json'), '-McpCmdPath', cmdPath], /symbolic link or junction/i)

        // Plant a junction at .claude.json.bak before register -> MUST refuse!
        const bakVictimDir = join(tmp, 'bak-guard')
        mkdirSync(bakVictimDir, { recursive: true })
        const bakCfg = join(bakVictimDir, '.claude.json')
        writeFileSync(bakCfg, '{"ok":true}\n', 'utf8')
        symlinkSync(realSub, bakCfg + '.bak', 'junction')
        expectFail(['-ClaudeConfigPath', bakCfg, '-McpCmdPath', cmdPath], /symbolic link or junction/i)
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true })
    }
  })
})

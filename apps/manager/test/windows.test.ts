// The Windows install files, checked from here: encodings Windows PowerShell 5.1
// needs, paths the installer copies, and — when PowerShell is available
// (PWSH=/path/to/pwsh) — that the scripts parse and the launcher compiles.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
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
    for (const f of ['install.ps1', 'uninstall.ps1']) {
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
    assert.match(install, /set `"NODE_OPTIONS=`"/, 'cc-haha-skin-mcp.cmd clears NODE_OPTIONS')
    assert.match(install, /function Remove-TreeSafe/, 'install.ps1 includes reparse-point-safe delete helper')
    const uninstall = readFileSync(join(WIN, 'uninstall.ps1'), 'utf8')
    assert.match(uninstall, /function Remove-TreeSafe/, 'uninstall.ps1 includes reparse-point-safe delete helper')
    assert.match(uninstall, /manager\.lock\*/, 'uninstall.ps1 cleans manager.lock*')
    const launcher = readFileSync(join(WIN, 'launcher.cs'), 'utf8')
    assert.match(launcher, /"run\.ts"/)
    assert.match(launcher, /SpecialFolder\.Windows/, 'launcher resolves explorer.exe via Windows directory')
    assert.ok(existsSync(join(ROOT, 'apps', 'manager', 'src', 'run.ts')))
    // C# 5 (what .NET Framework's compiler takes): no interpolated strings or null-conditional operators.
    assert.ok(!/\$"/.test(launcher) && !/\?\./.test(launcher), 'C# 5 only')
  })

  it('parses, and the launcher compiles', { skip: PWSH ? false : 'set PWSH to a PowerShell executable to run' }, () => {
    for (const f of ['install.ps1', 'uninstall.ps1']) {
      const out = execFileSync(PWSH!, ['-NoProfile', '-c', `$e=$null; [System.Management.Automation.Language.Parser]::ParseFile('${join(WIN, f)}', [ref]$null, [ref]$e) | Out-Null; if ($e) { $e | % { $_.ToString() } } else { 'ok' }`], { encoding: 'utf8' }).trim()
      assert.equal(out, 'ok', f)
    }
    const out = execFileSync(PWSH!, ['-NoProfile', '-c', `Add-Type -TypeDefinition (Get-Content -Raw -Encoding UTF8 '${join(WIN, 'launcher.cs')}') -Language CSharp; [CcHahaSkinLauncher]::Arguments('C:\\Users\\张三\\x\\run.ts', 'C:\\Users\\张三\\x', @('D:\\my project', 'say "hi"'))`], { encoding: 'utf8' }).trim()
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
})

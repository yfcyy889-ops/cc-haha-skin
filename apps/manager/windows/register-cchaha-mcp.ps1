# Register or unregister the local cc-haha-skin stdio MCP server in Claude / cc-haha config.
#
# Safety boundaries:
# - Never touches Claude Code Haha installation files (e.g. C:\Program Files\Claude Code Haha\).
# - Never prints or logs existing keys, tokens, or other MCP entries from .claude.json.
# - Uses Node.js (installed Claude Code Haha with ELECTRON_RUN_AS_NODE=1, or node.exe on PATH)
#   for lossless JSON parsing/serialization (preserving case-variant keys, empty keys, and &/<> characters).
# - Writes UTF-8 without BOM via atomic wx .tmp swap, with owner-only ACL hardened .bak backup.
#
# Compatible with Windows PowerShell 5.1+.

param(
  [string]$McpCmdPath,
  [string]$ClaudeConfigPath,
  [switch]$DryRun,
  [switch]$Unregister,
  [switch]$PurgeBackup
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$ServerName = 'cc-haha-skin'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path

function Expand-UserPath([string]$RawPath) {
  if ([string]::IsNullOrWhiteSpace($RawPath)) { return '' }
  $trimmed = $RawPath.Trim()
  if ($trimmed -eq '~') {
    if ([string]::IsNullOrWhiteSpace($env:USERPROFILE)) { throw 'USERPROFILE environment variable is not set.' }
    return $env:USERPROFILE
  }
  if ($trimmed.StartsWith('~/') -or $trimmed.StartsWith('~\')) {
    if ([string]::IsNullOrWhiteSpace($env:USERPROFILE)) { throw 'USERPROFILE environment variable is not set.' }
    return Join-Path $env:USERPROFILE $trimmed.Substring(2)
  }
  return $trimmed
}

function Assert-NoAdsOrReserved([string]$PathValue, [string]$Label) {
  $rest = if ($PathValue -match '^[A-Za-z]:[\\/]') { $PathValue.Substring(2) } else { $PathValue }
  if ($rest.IndexOf(':') -ge 0) {
    throw "Refusing NTFS Alternate Data Stream or colon in ${Label}: $PathValue"
  }
  foreach ($rawSeg in ($PathValue -split '[\\/]+')) {
    if ([string]::IsNullOrEmpty($rawSeg)) { continue }
    if ($rawSeg -match '^[A-Za-z]:$') { continue }
    $seg = $rawSeg.TrimEnd('.', ' ')
    if ($seg -match '^(?i)(con|prn|aux|nul|com[1-9]|lpt[1-9])([ .]*(\..*)?)?$') {
      throw "Refusing Windows reserved device name in ${Label}: $rawSeg"
    }
  }
}

function Read-RecordedCcHahaExe {
  $candidates = @()
  if (-not [string]::IsNullOrWhiteSpace($ScriptDir)) {
    $candidates += (Join-Path $ScriptDir 'cc-haha-path.txt')
  }
  if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    $candidates += (Join-Path $env:LOCALAPPDATA 'cc-haha-skin\cc-haha-path.txt')
  }
  foreach ($pathTxt in $candidates) {
    $item = $null
    try {
      $item = Get-Item -LiteralPath $pathTxt -Force -ErrorAction Stop
    } catch {
      continue
    }
    if ($null -eq $item -or $item.PSIsContainer -or [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      continue
    }
    if ($item.Length -le 0 -or $item.Length -gt 4096) { continue }
    try {
      $raw = [IO.File]::ReadAllText($pathTxt, [System.Text.Encoding]::UTF8)
      $line = ($raw -split '\r?\n', 2)[0].Trim()
      if (-not [string]::IsNullOrWhiteSpace($line) -and $line.IndexOf([char]0) -lt 0) {
        return $line
      }
    } catch {
      continue
    }
  }
  return $null
}

function Assert-SafeTargetPath([string]$RawPath, [string]$Label) {
  if ([string]::IsNullOrWhiteSpace($RawPath)) {
    throw "$Label path must not be empty."
  }
  if ($RawPath.IndexOf([char]0) -ge 0) {
    throw "$Label path must not contain NUL bytes."
  }
  if ($RawPath -match '^[\\/]{2}|^\\\\[?.]\\|^//[?.]/') {
    throw "Refusing UNC or device path for ${Label}: $RawPath"
  }
  Assert-NoAdsOrReserved $RawPath $Label
  $full = [IO.Path]::GetFullPath($RawPath)
  Assert-NoAdsOrReserved $full $Label

  foreach ($seg in ($full -split '[\\/]+')) {
    if ($seg.Trim().Equals('Claude Code Haha', [StringComparison]::OrdinalIgnoreCase)) {
      throw "Refusing to touch Claude Code Haha installation path for ${Label}: $full"
    }
  }

  $forbiddenRoots = @('C:\Program Files\Claude Code Haha')
  $candidateBases = @($env:ProgramFiles, ${env:ProgramFiles(x86)})
  if (-not [string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    $candidateBases += (Join-Path $env:LOCALAPPDATA 'Programs')
  }
  foreach ($base in $candidateBases) {
    if (-not [string]::IsNullOrWhiteSpace($base)) {
      $forbiddenRoots += (Join-Path $base 'Claude Code Haha')
    }
  }
  foreach ($root in $forbiddenRoots) {
    $normRoot = [IO.Path]::GetFullPath($root).TrimEnd('\')
    if ($full.Equals($normRoot, [StringComparison]::OrdinalIgnoreCase) -or
        $full.StartsWith(($normRoot + '\'), [StringComparison]::OrdinalIgnoreCase)) {
      throw "Refusing to touch Claude Code Haha installation path for ${Label}: $full"
    }
  }

  $cur = $full
  $isTarget = $true
  while (-not [string]::IsNullOrWhiteSpace($cur)) {
    $item = $null
    try {
      $item = Get-Item -LiteralPath $cur -Force -ErrorAction Stop
    } catch [System.Management.Automation.ItemNotFoundException], [System.IO.FileNotFoundException], [System.IO.DirectoryNotFoundException] {
      $item = $null
    }
    if ($null -ne $item) {
      if ([bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw "Refusing symbolic link or junction in $Label path: $cur"
      }
      if (-not $isTarget -and -not $item.PSIsContainer) {
        throw "Ancestor in $Label path is not a directory: $cur"
      }
    }
    $isTarget = $false
    $parent = Split-Path -Parent $cur
    if ([string]::IsNullOrWhiteSpace($parent) -or $parent -eq $cur) { break }
    $cur = $parent
  }

  return $full
}

function Resolve-DefaultClaudeConfigPath {
  if (-not [string]::IsNullOrWhiteSpace($env:CLAUDE_CONFIG_DIR)) {
    $expanded = Expand-UserPath $env:CLAUDE_CONFIG_DIR
    return Join-Path ([IO.Path]::GetFullPath($expanded)) '.claude.json'
  }
  if ([string]::IsNullOrWhiteSpace($env:USERPROFILE)) {
    throw 'Neither CLAUDE_CONFIG_DIR nor USERPROFILE is set.'
  }
  return Join-Path $env:USERPROFILE '.claude.json'
}

function Resolve-DefaultMcpCmdPath {
  if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
    throw 'LOCALAPPDATA environment variable is not set.'
  }
  return Join-Path $env:LOCALAPPDATA 'cc-haha-skin\cc-haha-skin-mcp.cmd'
}

function Invoke-NodeScript([string]$ExePath, [bool]$AsElectron, [string]$ScriptCode, [hashtable]$ExtraEnv, [int]$TimeoutMs) {
  $psi = New-Object System.Diagnostics.ProcessStartInfo
  $psi.FileName = $ExePath
  $psi.Arguments = '-'
  $psi.UseShellExecute = $false
  $psi.CreateNoWindow = $true
  $psi.RedirectStandardInput = $true
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $psi.StandardOutputEncoding = $Utf8NoBom
  $psi.StandardErrorEncoding = $Utf8NoBom
  $psi.EnvironmentVariables['NODE_OPTIONS'] = ''
  if ($AsElectron) {
    $psi.EnvironmentVariables['ELECTRON_RUN_AS_NODE'] = '1'
  } elseif ($psi.EnvironmentVariables.ContainsKey('ELECTRON_RUN_AS_NODE')) {
    $psi.EnvironmentVariables.Remove('ELECTRON_RUN_AS_NODE')
  }
  foreach ($k in $ExtraEnv.Keys) {
    $psi.EnvironmentVariables[$k] = [string]$ExtraEnv[$k]
  }
  $proc = [System.Diagnostics.Process]::Start($psi)
  try {
    $proc.StandardInput.Write($ScriptCode)
    $proc.StandardInput.Close()
    $outTask = $proc.StandardOutput.ReadToEndAsync()
    $errTask = $proc.StandardError.ReadToEndAsync()
    if (-not $proc.WaitForExit($TimeoutMs)) {
      try { $proc.Kill() } catch { }
      return @{ ExitCode = -1; Stdout = ''; Stderr = 'Timed out running Node runtime.'; TimedOut = $true }
    }
    return @{ ExitCode = $proc.ExitCode; Stdout = $outTask.Result.Trim(); Stderr = $errTask.Result.Trim(); TimedOut = $false }
  } finally {
    $proc.Dispose()
  }
}

function Test-NodeCandidate([string]$ExePath, [bool]$AsElectron) {
  if ([string]::IsNullOrWhiteSpace($ExePath)) { return $false }
  if ($ExePath.IndexOf([char]0) -ge 0) { return $false }
  if ($ExePath -match '^[\\/]{2}|^\\\\[?.]\\|^//[?.]/') { return $false }
  $rest = if ($ExePath -match '^[A-Za-z]:[\\/]') { $ExePath.Substring(2) } else { $ExePath }
  if ($rest.IndexOf(':') -ge 0) { return $false }
  $item = $null
  try {
    $item = Get-Item -LiteralPath $ExePath -Force -ErrorAction Stop
  } catch {
    return $false
  }
  if ($null -eq $item -or $item.PSIsContainer) { return $false }
  if ($AsElectron) {
    if ([bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { return $false }
    # Real Electron binaries are >100 MB; skip tiny test stubs that do not implement RunAsNode.
    if ($item.Length -lt 1048576) { return $false }
  }
  try {
    $probe = Invoke-NodeScript $ExePath $AsElectron "process.stdout.write('OK')" @{} 5000
    return ($probe.ExitCode -eq 0 -and $probe.Stdout -ceq 'OK')
  } catch {
    return $false
  }
}

function Resolve-NodeRuntime {
  $recordedExe = Read-RecordedCcHahaExe
  if (-not [string]::IsNullOrWhiteSpace($recordedExe) -and (Test-NodeCandidate $recordedExe $true)) {
    return @{ Exe = $recordedExe; Electron = $true }
  }
  $nodeCmd = Get-Command 'node.exe' -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($null -ne $nodeCmd -and (Test-NodeCandidate $nodeCmd.Source $false)) {
    return @{ Exe = $nodeCmd.Source; Electron = $false }
  }
  throw 'Neither Claude Code Haha (ELECTRON_RUN_AS_NODE=1) nor node.exe on PATH is available to losslessly edit .claude.json.'
}

function Protect-OwnerOnlyFile([string]$FilePath) {
  $acl = [IO.File]::GetAccessControl($FilePath, [System.Security.AccessControl.AccessControlSections]::Access)
  $acl.SetAccessRuleProtection($true, $false)
  foreach ($existingRule in @($acl.GetAccessRules($true, $true, [System.Security.Principal.SecurityIdentifier]))) {
    [void]$acl.RemoveAccessRule($existingRule)
  }
  $currentSid = [System.Security.Principal.WindowsIdentity]::GetCurrent().User
  $ownerRule = New-Object System.Security.AccessControl.FileSystemAccessRule(
    $currentSid,
    [System.Security.AccessControl.FileSystemRights]::FullControl,
    [System.Security.AccessControl.AccessControlType]::Allow
  )
  $acl.SetAccessRule($ownerRule)
  [IO.File]::SetAccessControl($FilePath, $acl)
}

function Backup-ConfigOwnerOnly([string]$SourcePath, [string]$Nonce) {
  if (-not [IO.File]::Exists($SourcePath)) { return }
  $bakPath = $SourcePath + '.bak'
  [void](Assert-SafeTargetPath $bakPath 'Backup')
  $existingBak = $null
  try {
    $existingBak = Get-Item -LiteralPath $bakPath -Force -ErrorAction Stop
  } catch [System.Management.Automation.ItemNotFoundException], [System.IO.FileNotFoundException], [System.IO.DirectoryNotFoundException] {
    $existingBak = $null
  }
  if ($null -ne $existingBak) {
    if ([bool]($existingBak.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      throw "Refusing symbolic link or junction for Backup: $bakPath"
    }
    if (-not $existingBak.PSIsContainer) {
      Protect-OwnerOnlyFile $bakPath
    }
    return
  }

  $bakTmp = '{0}.{1}.bak.tmp' -f $SourcePath, $Nonce
  try {
    $dstStream = New-Object System.IO.FileStream($bakTmp, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    $dstStream.Dispose()
    Protect-OwnerOnlyFile $bakTmp
    $srcStream = New-Object System.IO.FileStream($SourcePath, [IO.FileMode]::Open, [IO.FileAccess]::Read, [IO.FileShare]::ReadWrite)
    try {
      $writeStream = New-Object System.IO.FileStream($bakTmp, [IO.FileMode]::Truncate, [IO.FileAccess]::Write, [IO.FileShare]::None)
      try {
        $srcStream.CopyTo($writeStream)
      } finally {
        $writeStream.Dispose()
      }
    } finally {
      $srcStream.Dispose()
    }
    [void](Assert-SafeTargetPath $bakPath 'Backup')
    [IO.File]::Move($bakTmp, $bakPath)
    Protect-OwnerOnlyFile $bakPath
  } finally {
    if ([IO.File]::Exists($bakTmp)) {
      try { [IO.File]::Delete($bakTmp) } catch { }
    }
  }
}

function Warn-IfClaudeRunning {
  $running = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ProcessName -ieq 'claude' -or $_.ProcessName -ieq 'Claude Code Haha'
  })
  if ($running.Count -gt 0) {
    Write-Warning '[cc-haha-skin MCP] claude or Claude Code Haha is currently running; close or restart it after editing .claude.json to avoid concurrent overwrites.'
  }
}

$NodeBridgeScript = @'
const fs = require('fs');
const configPath = process.env.CCHAHA_MCP_CONFIG_PATH || '';
const action = process.env.CCHAHA_MCP_ACTION || '';
const serverName = process.env.CCHAHA_MCP_SERVER_NAME || '';
const cmdPath = process.env.CCHAHA_MCP_CMD_PATH || '';
const dryRun = process.env.CCHAHA_MCP_DRY_RUN === '1';
const tmpPath = process.env.CCHAHA_MCP_TMP_PATH || '';

function fail(code, msg) {
  process.stderr.write(code + ': ' + msg + '\n');
  process.exit(2);
}
function isPlainObj(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

if (!configPath || !serverName || (action !== 'register' && action !== 'unregister')) {
  fail('ERR_ARGS', 'Invalid bridge environment variables.');
}

let exists = false;
let rawText = '';
try {
  const st = fs.lstatSync(configPath);
  if (st.isSymbolicLink()) fail('ERR_SYMLINK', 'Refusing symbolic link config file.');
  if (!st.isFile()) fail('ERR_NOT_FILE', 'Config path is not a regular file.');
  exists = true;
  rawText = fs.readFileSync(configPath, 'utf8');
} catch (err) {
  if (!err || err.code !== 'ENOENT') fail('ERR_READ', 'Failed to read existing config file.');
}

if (rawText.charCodeAt(0) === 0xfeff) rawText = rawText.slice(1);

let root;
if (!exists || !rawText.trim()) {
  if (action === 'unregister') {
    process.stdout.write(exists ? 'empty' : 'missing');
    process.exit(0);
  }
  root = {};
} else {
  try {
    root = JSON.parse(rawText);
  } catch {
    fail('ERR_JSON_PARSE', 'Failed to parse existing JSON; refusing to overwrite.');
  }
  if (!isPlainObj(root)) {
    fail('ERR_ROOT_TYPE', 'Existing config is not a JSON object; refusing to overwrite.');
  }
}

const hasMcpProp = Object.prototype.hasOwnProperty.call(root, 'mcpServers');
if (hasMcpProp && root.mcpServers !== null && root.mcpServers !== undefined && !isPlainObj(root.mcpServers)) {
  fail('ERR_MCPSERVERS_TYPE', 'mcpServers is not a JSON object; refusing to overwrite.');
}

if (action === 'unregister') {
  if (!hasMcpProp || !isPlainObj(root.mcpServers) || !Object.prototype.hasOwnProperty.call(root.mcpServers, serverName)) {
    process.stdout.write('nochange');
    process.exit(0);
  }
  if (cmdPath) {
    const cur = root.mcpServers[serverName];
    const curCmd = cur && typeof cur === 'object' && typeof cur.command === 'string' ? cur.command : '';
    if (curCmd.toLowerCase() !== cmdPath.toLowerCase()) {
      process.stdout.write('mismatch');
      process.exit(0);
    }
  }
  if (dryRun) {
    process.stdout.write('dryrun-remove');
    process.exit(0);
  }
  delete root.mcpServers[serverName];
  if (!tmpPath) fail('ERR_TMP', 'Missing temp output path.');
  const out = JSON.stringify(root, null, 2) + '\n';
  fs.writeFileSync(tmpPath, out, { flag: 'wx', encoding: 'utf8', mode: 0o600 });
  process.stdout.write('staged');
  process.exit(0);
}

if (!hasMcpProp || root.mcpServers === null || root.mcpServers === undefined) {
  root.mcpServers = {};
}
if (Object.prototype.hasOwnProperty.call(root.mcpServers, serverName)) {
  const cur = root.mcpServers[serverName];
  if (isPlainObj(cur)) {
    const keys = Object.keys(cur).sort().join(',');
    if (keys === 'args,command' && cur.command === cmdPath && Array.isArray(cur.args) && cur.args.length === 0) {
      process.stdout.write('nochange');
      process.exit(0);
    }
  }
}
if (dryRun) {
  process.stdout.write('dryrun-register');
  process.exit(0);
}
root.mcpServers[serverName] = { command: cmdPath, args: [] };
if (!tmpPath) fail('ERR_TMP', 'Missing temp output path.');
const out = JSON.stringify(root, null, 2) + '\n';
fs.writeFileSync(tmpPath, out, { flag: 'wx', encoding: 'utf8', mode: 0o600 });
process.stdout.write('staged');
'@

function Invoke-AtomicConfigUpdate([string]$Action, [string]$DestPath, [string]$CmdValue, [bool]$IsDryRun) {
  $runtime = Resolve-NodeRuntime
  $parentDir = Split-Path -Parent $DestPath
  if (-not $IsDryRun -and $Action -eq 'register' -and -not [string]::IsNullOrWhiteSpace($parentDir)) {
    [void][System.IO.Directory]::CreateDirectory($parentDir)
  }
  [void](Assert-SafeTargetPath $DestPath 'ClaudeConfigPath')

  $nonce = '{0}.{1}' -f $PID, ([Guid]::NewGuid().ToString('N'))
  $tmpPath = '{0}.{1}.tmp' -f $DestPath, $nonce
  $swapBak = '{0}.{1}.swap.tmp' -f $DestPath, $nonce
  try {
    $envMap = @{
      CCHAHA_MCP_CONFIG_PATH = $DestPath
      CCHAHA_MCP_ACTION      = $Action
      CCHAHA_MCP_SERVER_NAME = $ServerName
      CCHAHA_MCP_CMD_PATH    = $CmdValue
      CCHAHA_MCP_DRY_RUN     = $(if ($IsDryRun) { '1' } else { '0' })
      CCHAHA_MCP_TMP_PATH    = $(if ($IsDryRun) { '' } else { $tmpPath })
    }
    $res = Invoke-NodeScript $runtime.Exe $runtime.Electron $NodeBridgeScript $envMap 15000
    if ($res.ExitCode -ne 0) {
      $reason = if (-not [string]::IsNullOrWhiteSpace($res.Stderr)) { $res.Stderr } else { "Failed to update JSON at $DestPath." }
      throw $reason
    }
    $status = $res.Stdout
    if ($status -eq 'staged') {
      Warn-IfClaudeRunning
      [void](Assert-SafeTargetPath $DestPath 'ClaudeConfigPath')
      if ([IO.File]::Exists($DestPath)) {
        Backup-ConfigOwnerOnly $DestPath $nonce
        [IO.File]::Replace($tmpPath, $DestPath, $swapBak, $true)
      } else {
        [IO.File]::Move($tmpPath, $DestPath)
      }
    }
    return $status
  } finally {
    if ([IO.File]::Exists($tmpPath)) {
      try { [IO.File]::Delete($tmpPath) } catch { }
    }
    if ([IO.File]::Exists($swapBak)) {
      try { [IO.File]::Delete($swapBak) } catch { }
    }
  }
}

$rawConfig = if ([string]::IsNullOrWhiteSpace($ClaudeConfigPath)) { Resolve-DefaultClaudeConfigPath } else { Expand-UserPath $ClaudeConfigPath }
$ConfigFull = Assert-SafeTargetPath $rawConfig 'ClaudeConfigPath'
$ConfigExists = [IO.File]::Exists($ConfigFull)

if ($Unregister) {
  $FilterCmdFull = ''
  if (-not [string]::IsNullOrWhiteSpace($McpCmdPath)) {
    $FilterCmdFull = Assert-SafeTargetPath (Expand-UserPath $McpCmdPath) 'McpCmdPath'
  }
  if (-not $ConfigExists) {
    Write-Output ("[cc-haha-skin MCP] {0}: config file not found at {1}; nothing to unregister." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ConfigFull))
    exit 0
  }

  $status = Invoke-AtomicConfigUpdate 'unregister' $ConfigFull $FilterCmdFull ([bool]$DryRun)
  switch ($status) {
    'missing' {
      Write-Output ("[cc-haha-skin MCP] {0}: config file not found at {1}; nothing to unregister." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ConfigFull))
      exit 0
    }
    'empty' {
      Write-Output ("[cc-haha-skin MCP] {0}: config file is empty at {1}; nothing to unregister." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ConfigFull))
      exit 0
    }
    'nochange' {
      Write-Output ("[cc-haha-skin MCP] {0}: mcpServers['{1}'] is not present in {2}." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ServerName, $ConfigFull))
      exit 0
    }
    'mismatch' {
      Write-Output ("[cc-haha-skin MCP] {0}: mcpServers['{1}'] points to a different launcher in {2}; leaving untouched." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ServerName, $ConfigFull))
      exit 0
    }
    'dryrun-remove' {
      Write-Output "[cc-haha-skin MCP] DryRun: would remove mcpServers['$ServerName'] from $ConfigFull (no files modified)."
      exit 0
    }
    'staged' {
      if ($PurgeBackup) {
        $bakPath = $ConfigFull + '.bak'
        if ([IO.File]::Exists($bakPath)) {
          [void](Assert-SafeTargetPath $bakPath 'Backup')
          [IO.File]::Delete($bakPath)
        }
      }
      Write-Output "[cc-haha-skin MCP] Unregistered mcpServers['$ServerName'] from $ConfigFull."
      exit 0
    }
    default {
      throw "Unexpected unregister result: $status"
    }
  }
}

$rawCmd = if ([string]::IsNullOrWhiteSpace($McpCmdPath)) { Resolve-DefaultMcpCmdPath } else { Expand-UserPath $McpCmdPath }
$McpCmdFull = Assert-SafeTargetPath $rawCmd 'McpCmdPath'
$McpCmdExists = [IO.File]::Exists($McpCmdFull)

if ($DryRun) {
  $escapedCmd = $McpCmdFull.Replace('\', '\\').Replace('"', '\"')
  $entryJson = '{"command":"' + $escapedCmd + '","args":[]}'
  Write-Output "[cc-haha-skin MCP] DryRun: target config = $ConfigFull (exists=$ConfigExists)"
  Write-Output "[cc-haha-skin MCP] DryRun: launcher exists = $McpCmdExists ($McpCmdFull)"
  Write-Output "[cc-haha-skin MCP] DryRun: planned mcpServers['$ServerName'] = $entryJson"
  exit 0
}

if (-not $McpCmdExists) {
  throw "MCP launcher not found at $McpCmdFull. Install cc-haha-skin first or pass -McpCmdPath."
}

$status = Invoke-AtomicConfigUpdate 'register' $ConfigFull $McpCmdFull $false
if ($status -eq 'nochange') {
  Write-Output "[cc-haha-skin MCP] Already registered mcpServers['$ServerName'] in $ConfigFull (no changes needed)."
  exit 0
}
if ($status -eq 'staged') {
  Write-Output "[cc-haha-skin MCP] Registered mcpServers['$ServerName'] -> $McpCmdFull in $ConfigFull."
  exit 0
}
throw "Unexpected register result: $status"

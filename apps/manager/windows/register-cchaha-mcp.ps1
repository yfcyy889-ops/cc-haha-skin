# Register or unregister the local cc-haha-skin stdio MCP server in Claude / cc-haha config.
#
# Safety boundaries:
# - Never touches Claude Code Haha installation files (e.g. C:\Program Files\Claude Code Haha\).
# - Never prints or logs existing keys, tokens, or other MCP entries from .claude.json.
# - Only reads/updates mcpServers["cc-haha-skin"] using UTF-8 without BOM, atomic .tmp swap,
#   and a one-time .bak backup when modifying an existing config file.
#
# Compatible with Windows PowerShell 5.1+.

param(
  [string]$McpCmdPath,
  [string]$ClaudeConfigPath,
  [switch]$DryRun,
  [switch]$Unregister
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$ServerName = 'cc-haha-skin'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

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
  $full = [IO.Path]::GetFullPath($RawPath)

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
    $item = Get-Item -LiteralPath $cur -Force -ErrorAction SilentlyContinue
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

function Write-JsonAtomic([string]$DestPath, [string]$JsonText) {
  $parentDir = Split-Path -Parent $DestPath
  if (-not [string]::IsNullOrWhiteSpace($parentDir) -and -not (Test-Path -LiteralPath $parentDir)) {
    New-Item -ItemType Directory -Force -Path $parentDir | Out-Null
  }
  [void](Assert-SafeTargetPath $DestPath 'ClaudeConfigPath')

  if ([IO.File]::Exists($DestPath)) {
    $bakPath = $DestPath + '.bak'
    [void](Assert-SafeTargetPath $bakPath 'Backup')
    if (-not [IO.File]::Exists($bakPath)) {
      [IO.File]::Copy($DestPath, $bakPath, $false)
    }
  }

  $nonce = '{0}.{1}' -f $PID, ([Guid]::NewGuid().ToString('N'))
  $tmpPath = '{0}.{1}.tmp' -f $DestPath, $nonce
  $swapBak = '{0}.{1}.swap.tmp' -f $DestPath, $nonce
  try {
    [IO.File]::WriteAllText($tmpPath, ($JsonText + "`n"), $Utf8NoBom)
    if ([IO.File]::Exists($DestPath)) {
      [IO.File]::Replace($tmpPath, $DestPath, $swapBak, $true)
    } else {
      [IO.File]::Move($tmpPath, $DestPath)
    }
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
  if (-not $ConfigExists) {
    Write-Output ("[cc-haha-skin MCP] {0}: config file not found at {1}; nothing to unregister." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ConfigFull))
    exit 0
  }

  $rawJson = [IO.File]::ReadAllText($ConfigFull, [System.Text.Encoding]::UTF8)
  if ([string]::IsNullOrWhiteSpace($rawJson)) {
    Write-Output ("[cc-haha-skin MCP] {0}: config file is empty at {1}; nothing to unregister." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ConfigFull))
    exit 0
  }

  $root = $null
  try {
    $root = ConvertFrom-Json -InputObject $rawJson
  } catch {
    throw "Failed to parse existing JSON at $ConfigFull; refusing to overwrite."
  }
  if ($null -eq $root -or $root -isnot [PSCustomObject]) {
    throw "Existing config at $ConfigFull is not a JSON object; refusing to overwrite."
  }

  $hasServer = $false
  if ($root.PSObject.Properties.Match('mcpServers').Count -gt 0 -and $null -ne $root.mcpServers) {
    if ($root.mcpServers -isnot [PSCustomObject]) {
      throw "mcpServers in $ConfigFull is not a JSON object; refusing to overwrite."
    }
    $hasServer = ($root.mcpServers.PSObject.Properties.Match($ServerName).Count -gt 0)
  }

  if (-not $hasServer) {
    Write-Output ("[cc-haha-skin MCP] {0}: mcpServers['{1}'] is not present in {2}." -f ($(if ($DryRun) { 'DryRun' } else { 'NoChange' }), $ServerName, $ConfigFull))
    exit 0
  }

  if ($DryRun) {
    Write-Output "[cc-haha-skin MCP] DryRun: would remove mcpServers['$ServerName'] from $ConfigFull (no files modified)."
    exit 0
  }

  $root.mcpServers.PSObject.Properties.Remove($ServerName)
  $updatedJson = ConvertTo-Json -InputObject $root -Depth 100
  Write-JsonAtomic $ConfigFull $updatedJson
  Write-Output "[cc-haha-skin MCP] Unregistered mcpServers['$ServerName'] from $ConfigFull."
  exit 0
}

$rawCmd = if ([string]::IsNullOrWhiteSpace($McpCmdPath)) { Resolve-DefaultMcpCmdPath } else { Expand-UserPath $McpCmdPath }
$McpCmdFull = Assert-SafeTargetPath $rawCmd 'McpCmdPath'
$McpCmdExists = [IO.File]::Exists($McpCmdFull)

$PlannedEntry = [ordered]@{
  command = $McpCmdFull
  args    = @()
}

if ($DryRun) {
  $entryJson = ConvertTo-Json -InputObject $PlannedEntry -Compress -Depth 4
  Write-Output "[cc-haha-skin MCP] DryRun: target config = $ConfigFull (exists=$ConfigExists)"
  Write-Output "[cc-haha-skin MCP] DryRun: launcher exists = $McpCmdExists ($McpCmdFull)"
  Write-Output "[cc-haha-skin MCP] DryRun: planned mcpServers['$ServerName'] = $entryJson"
  exit 0
}

if (-not $McpCmdExists) {
  throw "MCP launcher not found at $McpCmdFull. Install cc-haha-skin first or pass -McpCmdPath."
}

$root = $null
if ($ConfigExists) {
  $rawJson = [IO.File]::ReadAllText($ConfigFull, [System.Text.Encoding]::UTF8)
  if ([string]::IsNullOrWhiteSpace($rawJson)) {
    $root = New-Object PSObject
  } else {
    try {
      $root = ConvertFrom-Json -InputObject $rawJson
    } catch {
      throw "Failed to parse existing JSON at $ConfigFull; refusing to overwrite."
    }
    if ($null -eq $root -or $root -isnot [PSCustomObject]) {
      throw "Existing config at $ConfigFull is not a JSON object; refusing to overwrite."
    }
  }
} else {
  $root = New-Object PSObject
}

if ($root.PSObject.Properties.Match('mcpServers').Count -eq 0 -or $null -eq $root.mcpServers) {
  $root | Add-Member -MemberType NoteProperty -Name 'mcpServers' -Value (New-Object PSObject) -Force
} elseif ($root.mcpServers -isnot [PSCustomObject]) {
  throw "mcpServers in $ConfigFull is not a JSON object; refusing to overwrite."
}

$alreadyMatches = $false
if ($root.mcpServers.PSObject.Properties.Match($ServerName).Count -gt 0) {
  $existing = $root.mcpServers.$ServerName
  if ($existing -is [PSCustomObject]) {
    $propNames = @($existing.PSObject.Properties | ForEach-Object { $_.Name } | Sort-Object)
    $cmdProp = $existing.PSObject.Properties['command']
    $argsProp = $existing.PSObject.Properties['args']
    if (($propNames -join ',') -eq 'args,command' -and
        $null -ne $cmdProp -and $cmdProp.Value -ceq $McpCmdFull -and
        $null -ne $argsProp -and ($argsProp.Value -is [System.Array]) -and $argsProp.Value.Length -eq 0) {
      $alreadyMatches = $true
    }
  }
}

if ($alreadyMatches) {
  Write-Output "[cc-haha-skin MCP] Already registered mcpServers['$ServerName'] in $ConfigFull (no changes needed)."
  exit 0
}

$root.mcpServers | Add-Member -MemberType NoteProperty -Name $ServerName -Value $PlannedEntry -Force
$updatedJson = ConvertTo-Json -InputObject $root -Depth 100
Write-JsonAtomic $ConfigFull $updatedJson
Write-Output "[cc-haha-skin MCP] Registered mcpServers['$ServerName'] -> $McpCmdFull in $ConfigFull."
exit 0

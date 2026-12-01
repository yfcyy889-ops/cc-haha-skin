# Uninstall the cc-haha-skin manager for this user: shortcuts, launcher and
# program files. Asks whether to keep imported themes. cc-haha itself is not
# touched.
$ErrorActionPreference = 'Stop'
$Zh = (Get-Culture).Name -like 'zh*' -or (Get-UICulture).Name -like 'zh*'
function W([string]$zh, [string]$en) { if ($Zh) { $zh } else { $en } }
Add-Type -AssemblyName System.Windows.Forms
function Say([string]$zh, [string]$en, [string]$buttons = 'OK', [string]$icon = 'Question') { [System.Windows.Forms.MessageBox]::Show((W $zh $en), 'cc-haha-skin', $buttons, $icon) }

if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
  Say '找不到 LOCALAPPDATA 环境变量，无法安全卸载。' 'LOCALAPPDATA is not set; cannot safely uninstall.' 'OK' 'Warning' | Out-Null
  exit 1
}
Set-Location -LiteralPath $env:LOCALAPPDATA
[Environment]::CurrentDirectory = $env:LOCALAPPDATA
$Home_ = Join-Path $env:LOCALAPPDATA 'cc-haha-skin'

# Reparse-point-safe recursive delete for Windows PowerShell 5.1: unlinks NTFS junctions
# and directory symlinks directly without ever recursing into their targets.
function Remove-TreeSafe([string]$Path) {
  if ([string]::IsNullOrWhiteSpace($Path)) { return }
  $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
  if ($null -eq $item) { return }
  if ([bool]($item.Attributes -band [IO.FileAttributes]::ReadOnly)) {
    $item.Attributes = $item.Attributes -band (-bnot [IO.FileAttributes]::ReadOnly)
  }
  if ([bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    if ($item.PSIsContainer) {
      [IO.Directory]::Delete($item.FullName, $false)
    } else {
      [IO.File]::Delete($item.FullName)
    }
    return
  }
  if ($item.PSIsContainer) {
    foreach ($child in @(Get-ChildItem -LiteralPath $item.FullName -Force -ErrorAction Stop)) {
      Remove-TreeSafe $child.FullName
    }
    [IO.Directory]::Delete($item.FullName, $false)
  } else {
    [IO.File]::Delete($item.FullName)
  }
}

if ((Say '卸载 cc-haha-skin 换肤器？cc-haha 本身不受影响。' 'Uninstall the cc-haha-skin manager? cc-haha itself is not affected.' 'YesNo') -ne 'Yes') { exit 0 }

$HomeItem = Get-Item -LiteralPath $Home_ -Force -ErrorAction SilentlyContinue
$HomeIsReparse = $null -ne $HomeItem -and [bool]($HomeItem.Attributes -band [IO.FileAttributes]::ReparsePoint)
$LauncherPath = Join-Path $Home_ 'cc-haha-skin.exe'
$PathFile = Join-Path $Home_ 'cc-haha-path.txt'
$CcHahaExe = $null
if (-not $HomeIsReparse -and (Test-Path -LiteralPath $PathFile -PathType Leaf)) {
  $pathItem = Get-Item -LiteralPath $PathFile -Force -ErrorAction SilentlyContinue
  if ($null -ne $pathItem -and -not [bool]($pathItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    $rawExe = Get-Content -LiteralPath $PathFile -Raw -ErrorAction SilentlyContinue
    if ($rawExe) { $CcHahaExe = $rawExe.Trim() }
  }
}
$Running = Get-Process -Name 'cc-haha-skin' -ErrorAction SilentlyContinue |
  Where-Object { -not $_.Path -or $_.Path -ieq $LauncherPath } | Select-Object -First 1
if (-not $Running) {
  $Running = Get-Process -Name 'Claude Code Haha' -ErrorAction SilentlyContinue |
    Where-Object { -not $CcHahaExe -or -not $_.Path -or $_.Path -ieq $CcHahaExe } | Select-Object -First 1
}
if ($Running) {
  Say '请先完全退出 cc-haha（包括托盘图标），再卸载换肤器。' 'Quit cc-haha completely (including its tray icon) before uninstalling the manager.' 'OK' 'Warning' | Out-Null
  exit 1
}

$keep = (Say '保留你导入的主题吗？（选「是」以后重新安装还能用）' 'Keep the themes you imported? (Yes: they will be there if you install again.)' 'YesNo') -eq 'Yes'

$Errors = New-Object System.Collections.Generic.List[string]
function Try-Remove([string]$Path) {
  if ([string]::IsNullOrWhiteSpace($Path)) { return }
  if ($null -eq (Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue)) { return }
  try {
    Remove-TreeSafe $Path
  } catch {
    $Errors.Add(('{0}: {1}' -f $Path, $_.Exception.Message))
  }
}

$desktop = [Environment]::GetFolderPath('Desktop')
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'cc-haha-skin'
foreach ($name in @('cc-haha（主题版）.lnk', 'cc-haha (themes).lnk')) { Try-Remove (Join-Path $desktop $name) }
Try-Remove $menu
function Unregister-Protocol {
  if (Test-Path -LiteralPath 'HKCU:\Software\Classes\cc-haha-skin') {
    try {
      Remove-Item -Recurse -Force -LiteralPath 'HKCU:\Software\Classes\cc-haha-skin' -ErrorAction Stop
    } catch {
      $Errors.Add(('HKCU:\Software\Classes\cc-haha-skin: {0}' -f $_.Exception.Message))
    }
  }
}
Unregister-Protocol

# Best-effort unregister local MCP server entry pointing to this install before removing scripts.
if (-not $HomeIsReparse) {
  $RegisterMcpScript = Join-Path $Home_ 'register-cchaha-mcp.ps1'
  $RegisterMcpItem = Get-Item -LiteralPath $RegisterMcpScript -Force -ErrorAction SilentlyContinue
  if ($null -ne $RegisterMcpItem -and -not $RegisterMcpItem.PSIsContainer -and -not [bool]($RegisterMcpItem.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    try {
      & $RegisterMcpScript -Unregister -McpCmdPath (Join-Path $Home_ 'cc-haha-skin-mcp.cmd') | Out-Null
    } catch {
      # Best-effort only: uninstall must never fail if .claude.json is absent or cannot be updated.
    }
  }
}

if ($keep) {
  if ($HomeIsReparse) {
    Try-Remove $Home_
  } else {
    foreach ($item in @('app', 'app.previous', 'updates', 'inbox', 'start.ts', 'cc-haha-skin.exe', 'cc-haha-skin-mcp.cmd', 'register-cchaha-mcp.ps1', 'live-status.json', 'mcp-commands', 'mcp-receipts', 'cc-haha-skin.ico', 'cc-haha-path.txt', 'uninstall.ps1', 'manager.pid', 'logs')) {
      Try-Remove (Join-Path $Home_ $item)
    }
    if (Test-Path -LiteralPath $Home_ -PathType Container) {
      foreach ($lockItem in @(Get-ChildItem -LiteralPath $Home_ -Force -Filter 'manager.lock*' -ErrorAction SilentlyContinue)) {
        Try-Remove $lockItem.FullName
      }
    }
  }
} else {
  if (-not $HomeIsReparse) {
    foreach ($item in @('register-cchaha-mcp.ps1', 'live-status.json', 'mcp-commands', 'mcp-receipts')) {
      Try-Remove (Join-Path $Home_ $item)
    }
  }
  Try-Remove $Home_
}
if ($Errors.Count -gt 0) {
  $detail = ($Errors.ToArray() -join "`n")
  Say ("卸载未完全完成，以下项目未能删除：`n`n$detail") ("Uninstall finished with errors; some items could not be removed:`n`n$detail") 'OK' 'Warning' | Out-Null
  exit 1
}
Say '已卸载。' 'Uninstalled.' 'OK' 'Information' | Out-Null
exit 0

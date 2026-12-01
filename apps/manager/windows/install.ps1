# cc-haha-skin manager: install for the current Windows user.
#
# Started by cc-haha-skin-setup.cmd (repository root). Needs nothing that
# Windows does not already have: no Node, no download. It
#   1. finds cc-haha (the uninstall entries in the registry, the usual
#      folders, or asks you to pick Claude Code Haha.exe),
#   2. copies the manager, the theme engine and the official themes to
#      %LOCALAPPDATA%\cc-haha-skin\app,
#   3. compiles the small windowless launcher from launcher.cs,
#   4. puts "cc-haha（主题版）" on the desktop and in the Start menu.
# It never changes cc-haha's own files or shortcuts. Run it again to update;
# imported themes and settings are kept.
#
# Must run in Windows PowerShell 5.1 (powershell.exe), which can compile the
# launcher; the .cmd takes care of that.

param([switch]$Quiet, [string]$PayloadOnly)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$Repo = (Resolve-Path -LiteralPath (Join-Path $Here '..\..\..')).Path
if ([string]::IsNullOrWhiteSpace($env:LOCALAPPDATA)) {
  throw 'LOCALAPPDATA environment variable is not set.'
}
$Home_ = Join-Path $env:LOCALAPPDATA 'cc-haha-skin'
$App = Join-Path $Home_ 'app'
$Logs = Join-Path $Home_ 'logs'
$Zh = (Get-Culture).Name -like 'zh*' -or (Get-UICulture).Name -like 'zh*'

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

# Shared by normal setup and package verification in a fresh, explicit directory.
function Copy-ThemePayload([string]$Repo, [string]$App, [string]$DataDir) {
  $parts = @(
    @('apps\manager\src', 'apps\manager\src'),
    @('apps\manager\version.json', 'apps\manager\version.json'),
    @('apps\manager\windows\register-cchaha-mcp.ps1', 'apps\manager\windows\register-cchaha-mcp.ps1'),
    @('apps\mcp\src', 'apps\mcp\src'),
    @('apps\mcp\README.md', 'apps\mcp\README.md'),
    @('packages\engine\src', 'packages\engine\src'),
    @('themes', 'themes'),
    @('apps\web\data\official.json', 'apps\web\data\official.json')
  )
  foreach ($p in $parts) {
    $from = Join-Path $Repo $p[0]
    $to = Join-Path $App $p[1]
    if (-not (Test-Path -LiteralPath $from)) { throw "missing $from" }
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
    Copy-Item -Recurse -Force -LiteralPath $from -Destination $to
  }
  Get-ChildItem -LiteralPath $App -Recurse -File | ForEach-Object { Unblock-File -LiteralPath $_.FullName -ErrorAction SilentlyContinue }

  $bundle = Join-Path $Repo 'community-packs'
  if (!(Test-Path -LiteralPath $bundle -PathType Container)) { return }
  $library = Join-Path $DataDir 'themes'
  [IO.Directory]::CreateDirectory($library) | Out-Null
  foreach ($pack in Get-ChildItem -LiteralPath $bundle -File -Filter 'community-*.zip') {
    $dest = Join-Path $library $pack.Name
    if ([IO.File]::Exists($dest)) { continue }
    # Publish a complete file without overwriting an import created concurrently.
    $pending = Join-Path $library ([Guid]::NewGuid().ToString('N') + '.tmp')
    try {
      [IO.File]::Copy($pack.FullName, $pending)
      try { [IO.File]::Move($pending, $dest) }
      catch [IO.IOException] { if (![IO.File]::Exists($dest)) { throw } }
    } finally {
      if ([IO.File]::Exists($pending)) { [IO.File]::Delete($pending) }
    }
  }
}

function Assert-NotReparsePoint([string]$Path, [string]$Label) {
  if ([string]::IsNullOrWhiteSpace($Path)) { return }
  $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
  if ($null -ne $item -and [bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    throw "Refusing symbolic link or junction for ${Label}: $Path"
  }
}

function Clear-UnsafeTargetFile([string]$Path) {
  if ([string]::IsNullOrWhiteSpace($Path)) { return }
  $item = Get-Item -LiteralPath $Path -Force -ErrorAction SilentlyContinue
  if ($null -eq $item) { return }
  if ([bool]($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
    Remove-TreeSafe $Path
    return
  }
  if ($item.PSIsContainer) {
    throw "Refusing to overwrite directory with file: $Path"
  }
}

if ($PSBoundParameters.ContainsKey('PayloadOnly')) {
  if (!$PayloadOnly -or ![IO.Path]::IsPathRooted($PayloadOnly)) { throw 'PayloadOnly requires an absolute destination.' }
  $isolated = [IO.Path]::GetFullPath($PayloadOnly)
  $isolatedApp = Join-Path $isolated 'app'
  if ((Test-Path -LiteralPath $isolatedApp) -or $isolated.TrimEnd('\') -eq $Home_.TrimEnd('\')) {
    throw 'PayloadOnly requires a fresh app location outside the live manager home.'
  }
  Copy-ThemePayload $Repo $isolatedApp $isolated
  exit 0
}

Assert-NotReparsePoint $Home_ 'install home'
Assert-NotReparsePoint $Logs 'logs directory'
New-Item -ItemType Directory -Force -Path $Logs | Out-Null
Assert-NotReparsePoint $Logs 'logs directory'
$LogFile = Join-Path $Logs 'install.log'
function Log([string]$line) { Add-Content -LiteralPath $LogFile -Value ("{0} {1}" -f (Get-Date -Format s), $line) -Encoding UTF8 }
function W([string]$zh, [string]$en) { if ($Zh) { $zh } else { $en } }

Add-Type -AssemblyName System.Windows.Forms
function Say([string]$zh, [string]$en, [string]$icon = 'Information', [string]$buttons = 'OK') {
  return [System.Windows.Forms.MessageBox]::Show((W $zh $en), 'cc-haha-skin', $buttons, $icon)
}

Log "install from $Repo"
if ($PSVersionTable.PSEdition -eq 'Core') {
  Say '请用 cc-haha-skin-setup.cmd 运行（需要 Windows 自带的 PowerShell 5.1）。' 'Please run this through cc-haha-skin-setup.cmd (it needs Windows PowerShell 5.1).' 'Warning' | Out-Null
  exit 1
}

# ── 1. Find cc-haha ─────────────────────────────────────────────────────────

function Find-CcHaha {
  $found = @()
  foreach ($root in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall', 'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall')) {
    if (-not (Test-Path $root)) { continue }
    foreach ($key in Get-ChildItem $root -ErrorAction SilentlyContinue) {
      $p = Get-ItemProperty $key.PSPath -ErrorAction SilentlyContinue
      if ($p -and ($p.PSObject.Properties.Name -contains 'DisplayName') -and $p.DisplayName -like 'Claude Code Haha*' -and ($p.PSObject.Properties.Name -contains 'InstallLocation') -and $p.InstallLocation) {
        $found += (Join-Path $p.InstallLocation.Trim('"') 'Claude Code Haha.exe')
      }
    }
  }
  foreach ($base in @((Join-Path $env:LOCALAPPDATA 'Programs'), $env:ProgramFiles, ${env:ProgramFiles(x86)})) {
    if ($base) { $found += (Join-Path $base 'Claude Code Haha\Claude Code Haha.exe') }
  }
  foreach ($f in $found) { if (Test-Path -LiteralPath $f -PathType Leaf) { return $f } }
  return $null
}

$Exe = Find-CcHaha
if (-not $Exe) {
  Log 'cc-haha not found in the usual places; asking'
  Say '没在常见位置找到 cc-haha。接下来请选择 cc-haha 安装文件夹里的「Claude Code Haha.exe」。' "cc-haha was not found in the usual places. Next, please choose 'Claude Code Haha.exe' in cc-haha's install folder." | Out-Null
  $dlg = New-Object System.Windows.Forms.OpenFileDialog
  $dlg.Filter = 'Claude Code Haha.exe|Claude Code Haha.exe|*.exe|*.exe'
  $dlg.Title = (W '选择 Claude Code Haha.exe' 'Choose Claude Code Haha.exe')
  if ($dlg.ShowDialog() -ne 'OK') { Log 'cancelled'; exit 1 }
  $Exe = $dlg.FileName
}
Log "cc-haha: $Exe ($((Get-Item -LiteralPath $Exe).VersionInfo.ProductVersion))"

# The manager runs on cc-haha's own runtime; an app can switch that off (the
# RunAsNode fuse). Check before installing anything.
function Test-RunAsNode([string]$path) {
  $bytes = [System.IO.File]::ReadAllBytes($path)
  $text = [System.Text.Encoding]::GetEncoding(28591).GetString($bytes)
  $i = $text.IndexOf('dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX')
  if ($i -lt 0) { return $true }  # no fuses: the default, which allows it
  return $bytes[$i + 34] -ne 0x30  # version, count, then fuse 0 = RunAsNode ('0' = off)
}
if (-not (Test-RunAsNode $Exe)) {
  Log 'RunAsNode is switched off in this build'
  Say '这个版本的 cc-haha 关闭了换肤器需要的运行方式，暂时装不了。请把 install.log 发给作者。' 'This build of cc-haha switches off what the manager needs to run, so it cannot be installed for now. Please send install.log to the author.' 'Warning' | Out-Null
  exit 1
}

# ── 2. Stage and swap the manager, engine, themes and launcher ──────────────

function Test-IsManagerProcess([int]$ProcessId, [string]$CcHahaExe, [string]$LauncherExe) {
  if ($ProcessId -le 0) { return $false }
  $gp = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if ($null -eq $gp) { return $false }
  $exe = ''
  try { if ($gp.Path) { $exe = [string]$gp.Path } } catch { }
  if ($exe -and ($exe -ieq $CcHahaExe -or $exe -ieq $LauncherExe)) { return $true }
  $name = if ($gp.ProcessName) { [string]$gp.ProcessName } else { '' }
  if ($name -ieq 'Claude Code Haha' -or $name -ieq 'cc-haha-skin') { return $true }
  if ($name -ieq 'node') {
    $cmd = $null
    try {
      $cim = Get-CimInstance Win32_Process -Filter ("ProcessId={0}" -f $ProcessId) -ErrorAction Stop
      if ($cim -and $cim.CommandLine) { $cmd = [string]$cim.CommandLine }
    } catch {
      $cmd = $null
    }
    if ($null -eq $cmd) { return $true }
    return ($cmd -match '(?i)(?:apps[\\/]manager[\\/]src[\\/](?:run|main)\.ts|start\.ts|cc-haha-skin|windows-install\.test\.mjs)')
  }
  return $false
}

$Launcher = Join-Path $Home_ 'cc-haha-skin.exe'
$PidFile = Join-Path $Home_ 'manager.pid'
$Busy = Get-Process -Name ([IO.Path]::GetFileNameWithoutExtension($Exe)) -ErrorAction SilentlyContinue |
  Where-Object { $_.Path -ieq $Exe } | Select-Object -First 1
if (-not $Busy) {
  $Busy = Get-Process -Name 'cc-haha-skin' -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -ieq $Launcher } | Select-Object -First 1
}
if (-not $Busy -and (Test-Path -LiteralPath $PidFile -PathType Leaf)) {
  $ManagerPid = 0
  $RawPid = Get-Content -LiteralPath $PidFile -Raw -ErrorAction SilentlyContinue
  if ($RawPid -and [int]::TryParse($RawPid.Trim(), [ref]$ManagerPid) -and (Test-IsManagerProcess $ManagerPid $Exe $Launcher)) {
    $Busy = Get-Process -Id $ManagerPid -ErrorAction SilentlyContinue
  }
}
if ($Busy) {
  Log "installation stopped: cc-haha or its theme manager is running (PID $($Busy.Id))"
  Say "请先完全退出 cc-haha（包括托盘图标），再运行安装。日志：$LogFile" "Quit cc-haha completely (including its tray icon), then run setup again. Log: $LogFile" 'Warning' | Out-Null
  exit 1
}

$IconSource = Join-Path $Here 'cc-haha-skin.ico'
$IconFile = Join-Path $Home_ 'cc-haha-skin.ico'
$StageNonce = [Guid]::NewGuid().ToString('N')
$AppStage = Join-Path $Home_ ('app.stage.' + $StageNonce)
$AppBackup = Join-Path $Home_ ('app.prev.' + $StageNonce)
$LauncherStage = Join-Path $Home_ ('cc-haha-skin.stage.' + $StageNonce + '.exe')
$LauncherBackup = Join-Path $Home_ ('cc-haha-skin.prev.' + $StageNonce + '.exe')
$MovedLauncher = $false
$PlacedLauncher = $false
$MovedApp = $false
$SwapCommitted = $false

try {
  # Stage the complete app/ tree and compile the new launcher to temporary paths BEFORE touching live files.
  Copy-ThemePayload $Repo $AppStage $Home_

  $source = Get-Content -LiteralPath (Join-Path $Here 'launcher.cs') -Raw -Encoding UTF8
  if (Test-Path -LiteralPath $IconSource -PathType Leaf) {
    $cp = New-Object System.CodeDom.Compiler.CompilerParameters
    $cp.GenerateExecutable = $true
    $cp.OutputAssembly = $LauncherStage
    $cp.ReferencedAssemblies.Add('System.dll') | Out-Null
    $cp.CompilerOptions = ('/target:winexe /win32icon:"{0}"' -f $IconSource)
    Add-Type -TypeDefinition $source -Language CSharp -CompilerParameters $cp
  } else {
    Add-Type -TypeDefinition $source -Language CSharp -OutputAssembly $LauncherStage -OutputType WindowsApplication
  }
  Log "staged app and compiled launcher"

  # Swap launcher first so a locked cc-haha-skin.exe aborts cleanly without touching live app/.
  $ExistingLauncher = Get-Item -LiteralPath $Launcher -Force -ErrorAction SilentlyContinue
  if ($null -ne $ExistingLauncher) {
    if ([bool]($ExistingLauncher.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      Remove-TreeSafe $Launcher
    } else {
      try {
        [IO.File]::Move($Launcher, $LauncherBackup)
        $MovedLauncher = $true
      } catch {
        Say '「cc-haha（主题版）」正在运行。请先退出 cc-haha，再运行一次安装。' "'cc-haha (themes)' is running. Quit cc-haha first, then run setup again." 'Warning' | Out-Null
        exit 1
      }
    }
  }
  [IO.File]::Move($LauncherStage, $Launcher)
  $PlacedLauncher = $true

  # Swap app/ directory atomically with rollback if the move fails.
  $ExistingApp = Get-Item -LiteralPath $App -Force -ErrorAction SilentlyContinue
  if ($null -ne $ExistingApp) {
    if ([bool]($ExistingApp.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
      Remove-TreeSafe $App
    } else {
      [IO.Directory]::Move($App, $AppBackup)
      $MovedApp = $true
    }
  }
  [IO.Directory]::Move($AppStage, $App)
  $SwapCommitted = $true

  if ($MovedApp) { Remove-TreeSafe $AppBackup; $MovedApp = $false }
  if ($MovedLauncher) { Remove-TreeSafe $LauncherBackup; $MovedLauncher = $false }
} catch {
  if (-not $SwapCommitted) {
    if (-not (Test-Path -LiteralPath $App) -and $MovedApp -and (Test-Path -LiteralPath $AppBackup)) {
      try { [IO.Directory]::Move($AppBackup, $App) } catch { }
    }
    if ($MovedLauncher -and (Test-Path -LiteralPath $LauncherBackup)) {
      if ($PlacedLauncher -and (Test-Path -LiteralPath $Launcher)) {
        try { Remove-TreeSafe $Launcher } catch { }
      }
      if (-not (Test-Path -LiteralPath $Launcher)) {
        try { [IO.File]::Move($LauncherBackup, $Launcher) } catch { }
      }
    } elseif ($PlacedLauncher -and -not $MovedLauncher -and (Test-Path -LiteralPath $Launcher)) {
      try { Remove-TreeSafe $Launcher } catch { }
    }
  }
  throw
} finally {
  Remove-TreeSafe $AppStage
  Remove-TreeSafe $LauncherStage
}

$StartTsDest = Join-Path $Home_ 'start.ts'
$PathTxtDest = Join-Path $Home_ 'cc-haha-path.txt'
$UninstallDest = Join-Path $Home_ 'uninstall.ps1'
$RegisterMcpDest = Join-Path $Home_ 'register-cchaha-mcp.ps1'

Clear-UnsafeTargetFile $StartTsDest
Copy-Item -LiteralPath (Join-Path $Here 'bootstrap.ts') -Destination $StartTsDest -Force
Clear-UnsafeTargetFile $PathTxtDest
Set-Content -LiteralPath $PathTxtDest -Value $Exe -Encoding UTF8
Clear-UnsafeTargetFile $UninstallDest
Copy-Item -Force -LiteralPath (Join-Path $Here 'uninstall.ps1') -Destination $UninstallDest
if (Test-Path -LiteralPath (Join-Path $Here 'register-cchaha-mcp.ps1') -PathType Leaf) {
  Clear-UnsafeTargetFile $RegisterMcpDest
  Copy-Item -Force -LiteralPath (Join-Path $Here 'register-cchaha-mcp.ps1') -Destination $RegisterMcpDest
}
if (Test-Path -LiteralPath $IconSource -PathType Leaf) {
  Clear-UnsafeTargetFile $IconFile
  Copy-Item -Force -LiteralPath $IconSource -Destination $IconFile
}
Log "installed app to $App and launcher to $Launcher"

$McpCmd = Join-Path $Home_ 'cc-haha-skin-mcp.cmd'
$McpCmdTmp = Join-Path $Home_ ('cc-haha-skin-mcp.' + $StageNonce + '.tmp')
$McpExeEscaped = $Exe.Replace('%', '%%')
$McpContent = "@echo off`r`nsetlocal disabledelayedexpansion`r`nset `"NODE_OPTIONS=`"`r`nset `"ELECTRON_RUN_AS_NODE=1`"`r`nchcp 65001 >nul 2>&1`r`n`"$McpExeEscaped`" `"%~dp0app\apps\mcp\src\cli.ts`" %*`r`n"
[IO.File]::WriteAllText($McpCmdTmp, $McpContent, (New-Object System.Text.UTF8Encoding($false)))
Clear-UnsafeTargetFile $McpCmd
if ($null -ne (Get-Item -LiteralPath $McpCmd -Force -ErrorAction SilentlyContinue)) { Remove-TreeSafe $McpCmd }
[IO.File]::Move($McpCmdTmp, $McpCmd)
Log "wrote $McpCmd"

# ── 4. Shortcuts ───────────────────────────────────────────────────────────

$Name = W 'cc-haha（主题版）' 'cc-haha (themes)'
$shell = New-Object -ComObject WScript.Shell
function New-Shortcut([string]$path, [string]$target, [string]$arguments, [string]$icon, [string]$description, [string]$workingDirectory = $Home_) {
  $s = $shell.CreateShortcut($path)
  $s.TargetPath = $target
  $s.Arguments = $arguments
  $s.WorkingDirectory = $workingDirectory
  $s.IconLocation = $icon
  $s.Description = $description
  $s.Save()
}
$desktop = [Environment]::GetFolderPath('Desktop')
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'cc-haha-skin'
New-Item -ItemType Directory -Force -Path $menu | Out-Null
$desc = W '用 cc-haha-skin 换肤器打开 cc-haha' 'Open cc-haha with the cc-haha-skin manager'
$ShortcutIcon = if (Test-Path -LiteralPath $IconFile) { "$IconFile,0" } else { "$Exe,0" }
New-Shortcut (Join-Path $desktop "$Name.lnk") $Launcher '' $ShortcutIcon $desc
New-Shortcut (Join-Path $menu "$Name.lnk") $Launcher '' $ShortcutIcon $desc
New-Shortcut (Join-Path $menu ((W '卸载换肤器' 'Uninstall the manager') + '.lnk')) "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" "-NoProfile -ExecutionPolicy Bypass -STA -File `"$(Join-Path $Home_ 'uninstall.ps1')`"" "$env:SystemRoot\System32\shell32.dll,31" (W '卸载 cc-haha-skin 换肤器' 'Uninstall the cc-haha-skin manager') $env:LOCALAPPDATA
Log 'shortcuts created'

# ── 5. Protocol handler (cc-haha-skin://) ─────────────────────────────────

function Register-Protocol([string]$launcherPath) {
  $key = 'HKCU:\Software\Classes\cc-haha-skin'
  $cmd = Join-Path $key 'shell\open\command'
  New-Item -Path $cmd -Force | Out-Null
  Set-Item -Path $key -Value 'URL:cc-haha-skin Protocol'
  New-ItemProperty -Path $key -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
  Set-Item -Path $cmd -Value ('"{0}" --protocol-uri "%1"' -f $launcherPath)
  $ico = Join-Path (Split-Path -Parent $launcherPath) 'cc-haha-skin.ico'
  if (Test-Path -LiteralPath $ico) {
    $defIcon = Join-Path $key 'DefaultIcon'
    New-Item -Path $defIcon -Force | Out-Null
    Set-Item -Path $defIcon -Value ('{0},0' -f $ico)
  }
}
Register-Protocol $Launcher
Log 'protocol handler registered: cc-haha-skin://'

if ($Quiet) { exit 0 }
$answer = Say ("装好了。`n`n以后点桌面上的「$Name」打开 cc-haha，左下角「主题」里可以换主题、导入主题包。平时那个 cc-haha 图标照旧是原版。`n`n现在打开吗？（请先退出正在运行的 cc-haha）") ("Done.`n`nFrom now on, open cc-haha with '$Name' on the desktop; 'Themes' at the bottom left switches themes and imports packs. The usual cc-haha icon still opens the original.`n`nOpen it now? (Quit any running cc-haha first.)") 'Information' 'YesNo'
if ($answer -eq 'Yes') { Start-Process -FilePath $Launcher }
exit 0

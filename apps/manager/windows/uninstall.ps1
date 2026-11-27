# Uninstall the cc-haha-skin manager for this user: shortcuts, launcher and
# program files. Asks whether to keep imported themes. cc-haha itself is not
# touched.
$ErrorActionPreference = 'Continue'
$Home_ = Join-Path $env:LOCALAPPDATA 'cc-haha-skin'
$Zh = (Get-Culture).Name -like 'zh*' -or (Get-UICulture).Name -like 'zh*'
function W([string]$zh, [string]$en) { if ($Zh) { $zh } else { $en } }
Add-Type -AssemblyName System.Windows.Forms
function Say([string]$zh, [string]$en, [string]$buttons = 'OK') { [System.Windows.Forms.MessageBox]::Show((W $zh $en), 'cc-haha-skin', $buttons, 'Question') }

if ((Say '卸载 cc-haha-skin 换肤器？cc-haha 本身不受影响。' 'Uninstall the cc-haha-skin manager? cc-haha itself is not affected.' 'YesNo') -ne 'Yes') { exit 0 }
$keep = (Say '保留你导入的主题吗？（选「是」以后重新安装还能用）' 'Keep the themes you imported? (Yes: they will be there if you install again.)' 'YesNo') -eq 'Yes'

$desktop = [Environment]::GetFolderPath('Desktop')
$menu = Join-Path ([Environment]::GetFolderPath('Programs')) 'cc-haha-skin'
foreach ($name in @('cc-haha（主题版）.lnk', 'cc-haha (themes).lnk')) { Remove-Item -Force -ErrorAction SilentlyContinue (Join-Path $desktop $name) }
Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $menu
function Unregister-Protocol {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue 'HKCU:\Software\Classes\cc-haha-skin'
}
Unregister-Protocol
if ($keep) {
  foreach ($item in @('app', 'app.previous', 'updates', 'inbox', 'start.ts', 'cc-haha-skin.exe', 'cc-haha-skin-mcp.cmd', 'cc-haha-skin.ico', 'cc-haha-path.txt', 'uninstall.ps1', 'manager.pid', 'logs')) {
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue (Join-Path $Home_ $item)
  }
} else {
  Remove-Item -Recurse -Force -ErrorAction SilentlyContinue $Home_
}
Say '已卸载。' 'Uninstalled.' | Out-Null

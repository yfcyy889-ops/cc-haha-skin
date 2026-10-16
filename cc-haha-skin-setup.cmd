@echo off
rem Install the cc-haha-skin manager for this Windows user (see apps\manager\README.md).
rem Nothing is downloaded and cc-haha's own files are not changed.
setlocal
cd /d "%~dp0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0apps\manager\windows\install.ps1" %*
if errorlevel 1 (
  echo.
  echo Setup did not finish. The log is in %LOCALAPPDATA%\cc-haha-skin\logs\install.log
  pause
)

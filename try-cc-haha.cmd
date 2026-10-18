@echo off
rem Builds cc-haha with the custom-theme patch and opens it with its own data
rem folders, apart from the cc-haha you already use. Double-click to run.
rem What it does: scripts\try-cc-haha.mjs. How to undo: delete the work folder
rem it prints (by default \cc-haha-try on the drive of this folder).
setlocal
cd /d "%~dp0"
chcp 65001 >nul
set "BUN_DIR=%~dp0.tools\bun-1.4.3"
if exist "%BUN_DIR%\bun.exe" goto run
echo Downloading Bun 1.4.3 (about 40 MB, first time only)...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\try-cc-haha\get-bun.ps1" -Dest "%BUN_DIR%"
if errorlevel 1 goto failed

:run
"%BUN_DIR%\bun.exe" "%~dp0scripts\try-cc-haha.mjs" %*
set "CODE=%errorlevel%"
echo.
if "%CODE%"=="0" goto done
if "%CODE%"=="2" goto done
:failed
echo Stopped with an error. The message above says what happened.
pause
exit /b 1

:done
pause
exit /b 0

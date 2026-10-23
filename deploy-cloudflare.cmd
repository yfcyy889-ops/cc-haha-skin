@echo off
rem Puts this site on Cloudflare (Workers + D1 + R2) with your own Cloudflare
rem account. Double-click to run; run it again to publish the latest code.
rem What it does: scripts\deploy-cloudflare.mjs and apps\api\README.md.
rem Options: deploy-cloudflare.cmd --help. Needs Node.js 22.18 or newer.
setlocal
cd /d "%~dp0"
chcp 65001 >nul
where node >nul 2>nul
if errorlevel 1 goto nonode
node "%~dp0scripts\deploy-cloudflare.mjs" %*
set "CODE=%errorlevel%"
echo.
if "%CODE%"=="0" goto done
if "%CODE%"=="2" goto done
echo Stopped with an error. The message above says what happened.
pause
exit /b 1

:nonode
echo Node.js 22.18 or newer is needed: install the LTS version from
echo https://nodejs.org and then double-click this file again.
pause
exit /b 1

:done
pause
exit /b 0

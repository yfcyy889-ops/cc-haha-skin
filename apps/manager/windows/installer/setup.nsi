; cc-haha-skin manager: a Windows installer (per user, no administrator rights).
;
; Built by scripts/pack-windows.mjs (`npm run pack:windows -- --version 0.1.0`), which
; stages exactly the files cc-haha-skin-setup.cmd would use and passes:
;   VERSION   the version shown to people, e.g. 0.1.0
;   VERSION4  the same as four numbers for Windows, e.g. 0.1.0.0
;   PAYLOAD   the staged folder (repository layout)
;   OUTFILE   where to write the .exe
;
; The installer is only a friendly wrapper: it unpacks the files into a temporary
; folder and runs apps\manager\windows\install.ps1 from there, the same script the
; .cmd runs, so there is one installation path to test and maintain. That script
; finds cc-haha, copies the manager to %LOCALAPPDATA%\cc-haha-skin, compiles the
; launcher, adds the shortcuts and the uninstall entry. Nothing is downloaded and
; cc-haha's own files are not touched.

Unicode true
ManifestDPIAware true
!include "MUI2.nsh"
!include "x64.nsh"
!include "LogicLib.nsh"

!ifndef VERSION
  !define VERSION "0.0.0"
!endif
!ifndef VERSION4
  !define VERSION4 "0.0.0.0"
!endif
!ifndef PAYLOAD
  !error "PAYLOAD must name the staged folder (see scripts/pack-windows.mjs)"
!endif
!ifndef OUTFILE
  !define OUTFILE "cc-haha-skin-Setup.exe"
!endif

Name "cc-haha-skin"
Caption "cc-haha-skin ${VERSION}"
OutFile "${OUTFILE}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
BrandingText "cc-haha-skin ${VERSION}"

VIProductVersion "${VERSION4}"
VIAddVersionKey /LANG=0 "ProductName" "cc-haha-skin"
VIAddVersionKey /LANG=0 "FileDescription" "cc-haha-skin manager setup"
VIAddVersionKey /LANG=0 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=0 "CompanyName" "cc-haha-skin community project"
VIAddVersionKey /LANG=0 "LegalCopyright" "MIT License"
VIAddVersionKey /LANG=0 "Comments" "A community project, not made by the cc-haha team."

!define MUI_ICON "${__FILEDIR__}\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "$(WelcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(WelcomeText)"
!define MUI_FINISHPAGE_TITLE "$(FinishTitle)"
!define MUI_FINISHPAGE_TEXT "$(FinishText)"
!define MUI_FINISHPAGE_RUN
!define MUI_FINISHPAGE_RUN_TEXT "$(RunNow)"
!define MUI_FINISHPAGE_RUN_FUNCTION RunManager

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

; The first language is the fallback; Windows' own language picks between them.
!insertmacro MUI_LANGUAGE "SimpChinese"
!insertmacro MUI_LANGUAGE "English"

LangString WelcomeTitle ${LANG_SIMPCHINESE} "安装 cc-haha-skin 换肤器"
LangString WelcomeTitle ${LANG_ENGLISH} "Install the cc-haha-skin manager"
LangString WelcomeText ${LANG_SIMPCHINESE} "换肤器会打开你已经装好的 cc-haha，并给它换上主题。$\r$\n$\r$\n· 不修改 cc-haha 的任何文件，平时的 cc-haha 图标照旧是原版$\r$\n· 装在你自己的用户目录里，不需要管理员权限，不联网$\r$\n· 桌面和开始菜单会多一个「cc-haha（主题版）」$\r$\n$\r$\n开始前，请先完全退出 cc-haha（包括托盘图标）。"
LangString WelcomeText ${LANG_ENGLISH} "The manager opens the cc-haha you already have and dresses it in a theme.$\r$\n$\r$\n· cc-haha's own files are never changed; your usual cc-haha icon still opens the original$\r$\n· Installs in your own user folder: no administrator rights, no download$\r$\n· Adds 'cc-haha (themes)' to the desktop and the Start menu$\r$\n$\r$\nBefore you start, quit cc-haha completely (including its tray icon)."
LangString Working ${LANG_SIMPCHINESE} "正在找到 cc-haha 并安装换肤器……"
LangString Working ${LANG_ENGLISH} "Finding cc-haha and installing the manager…"
LangString Failed ${LANG_SIMPCHINESE} "安装没有完成。$\r$\n$\r$\n上面的提示说明了原因；完整记录在：$\r$\n$LOCALAPPDATA\cc-haha-skin\logs\install.log"
LangString Failed ${LANG_ENGLISH} "Setup did not finish.$\r$\n$\r$\nThe messages above say why; the full log is in:$\r$\n$LOCALAPPDATA\cc-haha-skin\logs\install.log"
LangString FinishTitle ${LANG_SIMPCHINESE} "装好了"
LangString FinishTitle ${LANG_ENGLISH} "All set"
LangString FinishText ${LANG_SIMPCHINESE} "以后点桌面上的「cc-haha（主题版）」打开 cc-haha，左下角「主题」里可以换主题、导入主题包。$\r$\n$\r$\n要回到原版，用平时的 cc-haha 图标打开即可；卸载在开始菜单的 cc-haha-skin 文件夹里。"
LangString FinishText ${LANG_ENGLISH} "From now on, open cc-haha with 'cc-haha (themes)' on the desktop; 'Themes' at the bottom left switches themes and imports packs.$\r$\n$\r$\nYour usual cc-haha icon still opens the original. To uninstall, use the cc-haha-skin folder in the Start menu."
LangString RunNow ${LANG_SIMPCHINESE} "现在打开 cc-haha（主题版）"
LangString RunNow ${LANG_ENGLISH} "Open cc-haha (themes) now"

Section "cc-haha-skin"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\payload"
  File /r "${PAYLOAD}\*.*"
  DetailPrint "$(Working)"
  ; The 64-bit Windows PowerShell, so the registry and Program Files look the way cc-haha's installer left them.
  ${If} ${RunningX64}
    ${DisableX64FSRedirection}
  ${EndIf}
  nsExec::ExecToLog '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -STA -File "$PLUGINSDIR\payload\apps\manager\windows\install.ps1" -Quiet'
  Pop $0
  ${If} ${RunningX64}
    ${EnableX64FSRedirection}
  ${EndIf}
  SetOutPath "$TEMP"
  ${If} $0 != "0"
    DetailPrint "install.ps1: $0"
    MessageBox MB_ICONEXCLAMATION|MB_OK "$(Failed)" /SD IDOK
    Abort
  ${EndIf}
SectionEnd

Function RunManager
  Exec '"$LOCALAPPDATA\cc-haha-skin\cc-haha-skin.exe"'
FunctionEnd

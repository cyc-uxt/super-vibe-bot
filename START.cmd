@echo off
setlocal
set "XDG_CONFIG_HOME=%~dp0.svb-preview\config"
node "%~dp0scripts\preview.mjs"
if errorlevel 1 goto failed
set "SVB_PROJECT=%~dp0.svb-preview\ideas"
if not "%~1"=="" set "SVB_PROJECT=%~f1"
if not exist "%SVB_PROJECT%\" goto failed
echo Super Vibe Bot - Tab: accept   Shift+Tab: different idea   Esc: hide
echo Model suggestions use the configured OpenCode provider. Review text before sending.
call opencode --standalone "%SVB_PROJECT%"
if errorlevel 1 goto failed
exit /b 0
:failed
echo Could not start. Check Node.js, OpenCode 2.1.4 and the project folder.
pause
exit /b 1

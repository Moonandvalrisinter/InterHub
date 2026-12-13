@echo off
setlocal
set "LAUNCHER=%~dp0release-interhub\InterHub-1.0.0.exe"

if not exist "%LAUNCHER%" (
  echo Launcher introuvable : "%LAUNCHER%"
  pause
  exit /b 1
)

start "" "%LAUNCHER%"
exit /b 0

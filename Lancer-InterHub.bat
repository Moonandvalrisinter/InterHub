@echo off
setlocal
set "LAUNCHER=%LOCALAPPDATA%\InterHub\InterHub.exe"
set "SETUP="

if exist "%LAUNCHER%" (
  start "" "%LAUNCHER%"
  exit /b 0
)

for /f "delims=" %%F in ('dir /b /o-d "%~dp0release\InterHub-Setup-*.exe" 2^>nul') do if not defined SETUP set "SETUP=%~dp0release\%%F"
if not defined SETUP for /f "delims=" %%F in ('dir /b /o-d "%~dp0release-appdata\InterHub-Setup-*.exe" 2^>nul') do if not defined SETUP set "SETUP=%~dp0release-appdata\%%F"
if not defined SETUP for /f "delims=" %%F in ('dir /b /o-d "%~dp0release-setup\InterHub-Setup-*.exe" 2^>nul') do if not defined SETUP set "SETUP=%~dp0release-setup\%%F"
if not exist "%SETUP%" (
  echo InterHub n'est pas installe et son programme d'installation est introuvable.
  pause
  exit /b 1
)

start "" "%SETUP%"
exit /b 0

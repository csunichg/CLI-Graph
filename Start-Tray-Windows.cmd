@echo off
setlocal
cd /d "%~dp0"
if exist "%~dp0tools\dotnet10\dotnet.exe" set "DOTNET_ROOT=%~dp0tools\dotnet10"
start "" "%~dp0build\windows-tray\CLI-Graph-Tray.exe" %*

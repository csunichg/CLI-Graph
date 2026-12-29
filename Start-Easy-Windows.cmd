@echo off
setlocal
cd /d "%~dp0"
node graph/windows-core-server.mjs --open --consumer %*

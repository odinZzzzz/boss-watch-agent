@echo off
setlocal
where pwsh.exe >nul 2>nul
if errorlevel 1 (
  echo This application requires PowerShell 7 and Node.js 22 or later.
  pause
  exit /b 1
)
pwsh.exe -NoProfile -File "%~dp0Start.ps1"
if errorlevel 1 pause

@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0scripts\local-service.ps1" start
if errorlevel 1 (
    if /i not "%~1"=="--no-pause" pause
    exit /b 1
)
if /i not "%~1"=="--no-browser" start "" "http://127.0.0.1:4196/login"
exit /b 0

@echo off
setlocal
powershell.exe -NoProfile -File "%~dp0scripts\local-service.ps1" stop
if errorlevel 1 (
    if /i not "%~1"=="--no-pause" pause
    exit /b 1
)
exit /b 0

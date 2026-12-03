@echo off
title SENTIENCE Countdown Lock Screen
cd /d "%~dp0"

rem ============================================================
rem  SENTIENCE 倒计时锁定屏 启动器（GBK/ANSI 编码，勿转存 UTF-8）
rem  双击出菜单；也支持: 启动.bat skip （联调快进直达倒计时）
rem ============================================================

set "EXTRA="
if /i "%~1"=="skip" set "EXTRA=?skip=1"
if not "%~1"=="" goto have_mode

echo ================================================
echo    SENTIENCE  -  倒计时锁定屏
echo ================================================
echo    [1] 正式流程   完整动画 + 倒计时至 12.5 凌晨
echo    [2] 联调快进   直达倒计时（归零态）
echo ================================================
choice /c 12 /n /m "  选择模式 [1/2]: "
if errorlevel 2 (set "EXTRA=?skip=1") else (set "EXTRA=")
cls

:have_mode
rem ===== 查找 Python：py 启动器优先，python 兜底 =====
set "PY="
where py >nul 2>nul && set "PY=py"
if not defined PY (
    where python >nul 2>nul && set "PY=python"
)
if not defined PY (
    echo [错误] 未找到 Python。请安装 Python 后重试。
    pause
    exit /b 1
)

rem ===== 端口复用检测（/c: 字面匹配） =====
netstat -ano | findstr /c:":8901 " | findstr "LISTENING" >nul
if %errorlevel%==0 goto use_existing

echo [启动] 正在启动本地服务 http://127.0.0.1:8901 ...
start "SENTIENCE SERVER" /min %PY% -m http.server 8901 --bind 127.0.0.1

rem ===== 等待端口就绪（最多 15 秒） =====
set /a tries=0
:waitport
timeout /t 1 /nobreak >nul
netstat -ano | findstr /c:":8901 " | findstr "LISTENING" >nul && goto ready
set /a tries+=1
if %tries% lss 15 goto waitport
echo [错误] 服务 15 秒内未能启动，请检查 Python 或端口占用后重试。
pause
exit /b 1

:use_existing
echo [信息] 检测到 8901 端口已有服务，直接复用。

:ready
start "" "http://127.0.0.1:8901/index.html%EXTRA%"
echo.
echo  * 已在浏览器打开。页面加载后建议按 Ctrl+F5 强制刷新。
echo  * 服务运行在最小化的 "SENTIENCE SERVER" 窗口里，
echo    演示结束后关闭那个窗口即可停止服务。
echo  * 完整流程约 20 秒（boot - 标题 - 短路 - 数字雨），
echo    之后倒计时常驻，走到 12 月 5 日凌晨自动归零反转。
echo.
echo  窗口将在 10 秒后自动关闭（服务不受影响）
timeout /t 10 /nobreak >nul

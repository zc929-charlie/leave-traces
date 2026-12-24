@echo off
chcp 65001 >nul
setlocal
title 留迹 · 本地预览
cd /d "%~dp0"

echo ==========================================
echo   留迹 LIUJI · 本地预览
echo   源码目录：%CD%
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [×] 没有检测到 Node.js。
  echo     请先安装 Node.js 20 或更高版本：https://nodejs.org/
  pause
  exit /b 1
)

if not exist node_modules (
  echo [1/3] 首次运行，正在安装依赖，请稍候...
  call npm ci --ignore-scripts --no-fund --no-audit
  if errorlevel 1 (
    echo       npm ci 失败，改用 npm install 重试...
    call npm install --no-fund --no-audit
    if errorlevel 1 (
      echo [×] 依赖安装失败，请检查网络，或把上面的报错发给我。
      pause
      exit /b 1
    )
  )
) else (
  echo [1/3] 依赖已存在，跳过安装。
)

echo [2/3] 正在构建生产版本...
call npm run build
if errorlevel 1 (
  echo [×] 构建失败，请把上面的报错发给我。
  pause
  exit /b 1
)

echo [3/3] 启动本地预览：http://127.0.0.1:7100/leave-traces/
echo       浏览器会在服务就绪后自动打开；关闭本窗口即停止服务。
echo.
start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 5; Start-Process 'http://127.0.0.1:7100/leave-traces/'"
call npm run preview -- --host 127.0.0.1 --port 7100 --strictPort

echo.
echo 服务已停止。若提示端口被占用，请先关闭占用 7100 端口的程序再重试。
pause

@echo off
chcp 65001 >nul
setlocal
title 留迹 · 演示服务
cd /d "%~dp0"

echo ==========================================
echo   留迹 LIUJI · 本机演示服务
echo   注册 / 登录 / 按账号同步
echo ==========================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [×] 没有检测到 Node.js，请先安装 Node.js 20 或更高版本：https://nodejs.org/
  pause
  exit /b 1
)

echo 服务地址：http://127.0.0.1:8787
echo 账号数据保存在 .local-data\demo-server\，删除该目录即可重置。
echo 关闭本窗口即停止服务。
echo.

start "" powershell -NoProfile -WindowStyle Hidden -Command "Start-Sleep -Seconds 2; Start-Process 'http://127.0.0.1:8787/'"
call node server\demo-server.mjs

echo.
echo 服务已停止。
pause

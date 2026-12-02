@echo off
setlocal
cd /d "%~dp0"
where.exe npm.cmd >nul 2>nul
if errorlevel 1 (
  echo Node.js and npm are required to run Frame Room.
  pause
  exit /b 1
)
call :openRunningServer
if not errorlevel 1 exit /b 0

if not exist "node_modules\.bin\vite.cmd" (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm.cmd run dev -- --open
set "frameRoomExit=%ERRORLEVEL%"
if "%frameRoomExit%"=="0" exit /b 0
call :openRunningServer --wait
if not errorlevel 1 exit /b 0
pause
exit /b %frameRoomExit%

:openRunningServer
for /f "delims=" %%U in ('node "scripts\find-dev-server.mjs" %1') do (
  echo Opening Frame Room at %%U
  start "" "%%U"
  exit /b 0
)
exit /b 1

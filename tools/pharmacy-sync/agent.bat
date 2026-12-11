@echo off
REM EduVault pharmacy stock sync agent — keeps the window open so the log is visible.
REM Double-click to start, or let install-task.ps1 run it at every login.
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 (
  py agent.py %*
  goto :done
)

where python >nul 2>nul
if %errorlevel%==0 (
  python agent.py %*
  goto :done
)

echo Python 3 was not found. Install it from https://www.python.org/downloads/windows/
echo (tick "Add python.exe to PATH" during setup), then run this file again.
pause

:done
if errorlevel 1 pause

@echo off
rem Starts the dashboard from any folder. Options: --port N, --no-open
setlocal
set "PY=python"
python -c "" >nul 2>nul || set "PY=py -3"
%PY% -B -X utf8 "%~dp0server.py" %*
exit /b %errorlevel%

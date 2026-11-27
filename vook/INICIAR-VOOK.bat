@echo off
cd /d "%~dp0"
set VOOK_DEMO=1
set VOOK_DB=vook-demo.sqlite
where python >nul 2>nul
if errorlevel 1 (
 echo Instale Python 3.11 ou mais recente e adicione ao PATH.
 pause
 exit /b 1
)
start "" http://127.0.0.1:8000
python app.py
pause

@echo off
cd /d "%~dp0"
set VOOK_DEMO=1
set VOOK_DB=vook-demo.sqlite
where python >nul 2>nul
if errorlevel 1 (
 echo Instale o Python 3.11 ou mais recente em python.org ^(marque "Add python.exe to PATH"^) e abra este arquivo de novo.
 pause
 exit /b 1
)
echo Iniciando a Capital Nutri RH... o navegador abre em instantes. Para encerrar, feche esta janela.
start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:8000/app"
python app.py
pause

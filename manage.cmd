@echo off
setlocal
cd /d "%~dp0"
where python >nul 2>nul
if %errorlevel%==0 (
    python manage.py %*
) else (
    where py >nul 2>nul
    if errorlevel 1 (
        echo Khong tim thay Python. Cai Python 3 va tick "Add Python to PATH".
        pause
        exit /b 1
    )
    py -3 manage.py %*
)

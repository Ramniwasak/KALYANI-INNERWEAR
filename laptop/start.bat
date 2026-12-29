@echo off
title Kalyani login test
set "V=@VERSION@"
set "D=%LOCALAPPDATA%\KalyaniMySQL"
set "KALYANI_DATA=%~dp0data"
set "A=%D%\app-%V%"
if exist "%A%\ready.txt" goto run
echo Getting ready. Only the first time: 1 or 2 minutes, please do not close this window...
if not exist "%A%" mkdir "%A%"
"%SystemRoot%\System32\tar.exe" -xf "%~dp0kalyani-app.zip" -C "%A%"
if errorlevel 1 goto bad
echo ok> "%A%\ready.txt"
:run
"%A%\python\python.exe" -E -s "%A%\start.py"
if errorlevel 1 goto bad
exit /b
:bad
echo.
echo The software did not start.
pause

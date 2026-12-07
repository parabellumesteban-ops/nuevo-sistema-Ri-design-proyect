@echo off
rem RuizOS en modo produccion (version comercial) en esta computadora: doble clic aqui.
rem Instala lo que falte, compila, crea el primer administrador y arranca con HTTPS. Ver README.
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1" %*
echo.
pause

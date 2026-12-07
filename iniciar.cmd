@echo off
rem Arranque rapido de RuizOS en Windows: doble clic aqui.
rem Instala lo que falte, prepara la base y abre el admin y el portal. Ver README.
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\iniciar.ps1" %*
if errorlevel 1 (
  echo.
  echo Si hubo un error, el mensaje esta arriba.
  pause
)

@echo off
title Sumi-Kami
rem Double-cliquer sur ce fichier pour lancer le jeu dans le navigateur.
cd /d "%~dp0"

where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe. Telechargez-le sur https://nodejs.org
  pause
  exit /b 1
)

if not exist node_modules (
  echo Premiere fois : installation des dependances...
  call npm install
)

echo.
echo Le jeu va s'ouvrir dans le navigateur.
echo Fermez cette fenetre pour arreter le jeu.
echo.
call npm run dev -- --open
pause

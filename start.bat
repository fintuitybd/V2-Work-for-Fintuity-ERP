@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul
title Fintuity Accounting Suite - Setup and Server

echo ======================================================================
echo           FINTUITY ACCOUNTING SUITE - ONE-CLICK LAUNCHER              
echo ======================================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
    if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
    if exist "%ProgramFiles(x86)%\nodejs\node.exe" set "PATH=%ProgramFiles(x86)%\nodejs;%PATH%"
    if exist "%LocalAppData%\Programs\node\node.exe" set "PATH=%LocalAppData%\Programs\node;%PATH%"
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [INFO] Node.js was not detected in PATH.
    echo [INFO] Checking Windows Package Manager winget...
    where winget >nul 2>nul
    if %errorlevel% equ 0 (
        echo [INFO] Installing Node.js LTS via winget...
        winget install OpenJS.NodeJS.LTS --accept-package-agreements --accept-source-agreements --silent
        if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
    )
)

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo.
    echo ======================================================================
    echo [ERROR] Node.js is required to run Fintuity Accounting Suite.
    echo.
    echo Please download and install Node.js LTS from:
    echo https://nodejs.org/
    echo.
    echo After installing Node.js, run this file again.
    echo ======================================================================
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo [INFO] Installing project dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install dependencies.
        pause
        exit /b %errorlevel%
    )
)

if not exist "server\node_modules\" (
    echo [INFO] Installing server workspace dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] Failed to install server dependencies.
        pause
        exit /b %errorlevel%
    )
)

node scripts\launcher.mjs

if %errorlevel% neq 0 (
    echo.
    echo ======================================================================
    echo [ERROR] Application exited with an error. Check output above.
    echo ======================================================================
    echo.
    pause
)
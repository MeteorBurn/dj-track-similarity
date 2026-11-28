@echo off
setlocal EnableExtensions DisableDelayedExpansion

set "PROJECT_ROOT=%~dp0."
set "PORT=8765"
set "FRONTEND_PORT=5173"
set "DB_DIR=%~dp0database"
set "DEFAULT_DB_PATH=%DB_DIR%\database.sqlite"
set "DB_PATH="
set "DB_CREATE="
set "MODE="
set "FRONTEND_HOST="
set "FRONTEND_URL="
set "INTERACTIVE_START=0"

if "%~1"=="" set "INTERACTIVE_START=1"

if /I "%~1"=="help" goto :usage
if /I "%~1"=="--help" goto :usage
if /I "%~1"=="/?" goto :usage

if /I "%~1"=="local" goto :select_local
if /I "%~1"=="localhost" goto :select_local
if /I "%~1"=="127.0.0.1" goto :select_local
if /I "%~1"=="--local" goto :select_local
if /I "%~1"=="lan" goto :select_lan
if /I "%~1"=="network" goto :select_lan
if /I "%~1"=="0.0.0.0" goto :select_lan
if /I "%~1"=="--lan" goto :select_lan
goto :mode_selected

:select_local
set "MODE=local"
goto :mode_selected

:select_lan
set "MODE=lan"
goto :mode_selected

:mode_selected
if not defined MODE (
    echo DJ Track Similarity UI server
    echo.
    if "%INTERACTIVE_START%"=="1" (
        call :prompt_database
        if errorlevel 1 goto :setup_error
        call :normalize_database_path
        call :confirm_database
        if errorlevel 1 goto :setup_error
    )
    call :prompt_mode
)

if /I "%MODE%"=="lan" (
    set "HOST=0.0.0.0"
) else (
    set "MODE=local"
    set "HOST=127.0.0.1"
)

cd /d "%PROJECT_ROOT%" || goto :setup_error

if not exist "%PROJECT_ROOT%\.venv\Scripts\activate.bat" (
    echo [ERROR] Local virtual environment was not found:
    echo         %PROJECT_ROOT%\.venv
    echo.
    echo Create it and install the project first:
    echo   pwsh -NoProfile -File install.ps1
    goto :setup_error
)

call "%PROJECT_ROOT%\.venv\Scripts\activate.bat"
if errorlevel 1 goto :setup_error

where dj-sim >nul 2>nul
if errorlevel 1 (
    echo [ERROR] dj-sim is not available in the activated environment.
    echo.
    echo Install the project first:
    echo   pwsh -NoProfile -File install.ps1
    goto :setup_error
)

if exist "%PROJECT_ROOT%\.tools\install\node\npm.cmd" set "PATH=%PROJECT_ROOT%\.tools\install\node;%PATH%"

where npm >nul 2>nul
if errorlevel 1 (
    echo [ERROR] npm is not available on PATH.
    echo.
    echo Run the complete installer first:
    echo   pwsh -NoProfile -File install.ps1
    goto :setup_error
)

if /I "%MODE%"=="lan" call :detect_lan_ip

if /I "%MODE%"=="lan" (
    set "FRONTEND_HOST=0.0.0.0"
    if defined LAN_IP (
        set "FRONTEND_URL=http://%LAN_IP%:%FRONTEND_PORT%/"
    ) else (
        set "FRONTEND_URL=http://127.0.0.1:%FRONTEND_PORT%/"
    )
) else (
    set "FRONTEND_HOST=127.0.0.1"
    set "FRONTEND_URL=http://127.0.0.1:%FRONTEND_PORT%/"
)

echo Starting DJ Track Similarity UI server...
echo.
if defined DB_PATH echo Database: "%DB_PATH%"
echo Open UI: %FRONTEND_URL%
echo Backend API: http://127.0.0.1:%PORT%/
if /I "%MODE%"=="lan" (
    if defined LAN_IP (
        echo Local network UI: http://%LAN_IP%:%FRONTEND_PORT%/
    ) else (
        echo Local network UI: http://^<this-computer-lan-ip^>:%FRONTEND_PORT%/
    )
    echo.
    echo Leave this window open while using the UI.
    echo Press Ctrl+C to stop the server.
    echo If another device cannot connect, allow Python and Node.js through Windows Firewall.
) else (
    echo Local mode only. Other devices on the LAN cannot connect to this process.
    echo.
    echo Leave this window open while using the UI.
    echo Press Ctrl+C to stop the server.
)
echo.

set "DJ_TRACK_SIMILARITY_LAUNCHER_HOST=%HOST%"
set "DJ_TRACK_SIMILARITY_LAUNCHER_PORT=%PORT%"
set "DJ_TRACK_SIMILARITY_LAUNCHER_DATABASE=%DB_PATH%"
set "DJ_TRACK_SIMILARITY_LAUNCHER_CREATE=%DB_CREATE%"
set "DJ_TRACK_SIMILARITY_LAUNCHER_FRONTEND_DEV=1"
set "DJ_TRACK_SIMILARITY_LAUNCHER_FRONTEND_HOST=%FRONTEND_HOST%"
python "%PROJECT_ROOT%\scripts\run_server_launcher.py" %*
set "EXIT_CODE=%ERRORLEVEL%"

echo.
echo Server stopped with exit code %EXIT_CODE%.
exit /b %EXIT_CODE%

:prompt_database
echo Default database, used on empty input: "%DEFAULT_DB_PATH%"
setlocal EnableDelayedExpansion
set "DB_COUNT=0"
if exist "%DB_DIR%\" (
    for %%F in ("%DB_DIR%\*.sqlite") do (
        if /I "%%~xF"==".sqlite" (
            set /a DB_COUNT+=1
            set "DB_CANDIDATE_!DB_COUNT!=%%~fF"
            set "DB_NAME_!DB_COUNT!=%%~nxF"
        )
    )
)

if "!DB_COUNT!"=="0" (
    endlocal
    goto :prompt_database_path
)

echo Found existing databases in "%DB_DIR%":
for /l %%I in (1,1,!DB_COUNT!) do (
    echo   %%I. !DB_NAME_%%I!
)
echo.
set "DB_CHOICE="
set /p "DB_CHOICE=Database [1-!DB_COUNT!, a name or a path]: "
if not defined DB_CHOICE (
    endlocal
    goto :use_default_database
)

set "SELECTED_PATH="
echo !DB_CHOICE!| findstr /r "^[1-9][0-9]*$" >nul
if not errorlevel 1 if !DB_CHOICE! LEQ !DB_COUNT! (
    for %%N in (!DB_CHOICE!) do set "SELECTED_PATH=!DB_CANDIDATE_%%N!"
)
if not defined SELECTED_PATH set "SELECTED_PATH=!DB_CHOICE!"

endlocal & set "DB_PATH=%SELECTED_PATH%"
echo.
exit /b 0

:prompt_database_path
set "DB_PATH="
set /p "DB_PATH=Database name or path: "
if not defined DB_PATH goto :use_default_database
echo.
exit /b 0

:use_default_database
rem Empty input opens the default library; a missing one is created without asking.
set "DB_PATH=%DEFAULT_DB_PATH%"
if not exist "%DB_PATH%" set "DB_CREATE=1"
if defined DB_CREATE echo The default database does not exist yet and will be created.
echo.
exit /b 0

:normalize_database_path
rem A bare name, with no folder, is a library in the project's database folder,
rem and a name without an extension gets .sqlite. Quotes from a copied path are
rem dropped, and the result is made absolute so the prompts show the real file.
rem Delayed expansion stays off here: it would eat a "!" in the path.
set "DB_PATH=%DB_PATH:"=%"
for %%P in ("%DB_PATH%") do if "%%~xP"=="" set "DB_PATH=%DB_PATH%.sqlite"
for %%P in ("%DB_PATH%") do if "%%~nxP"=="%DB_PATH%" set "DB_PATH=%DB_DIR%\%DB_PATH%"
for %%P in ("%DB_PATH%") do set "DB_PATH=%%~fP"
exit /b 0

:database_required
echo [ERROR] No database selected. Choose a database explicitly.
exit /b 1

:confirm_database
rem A typed path that does not exist becomes a new library only after an explicit "y".
if defined DB_CREATE exit /b 0
setlocal EnableDelayedExpansion
if exist "!DB_PATH!" (
    endlocal
    exit /b 0
)
set "DB_CREATE_CHOICE="
set /p "DB_CREATE_CHOICE=Database not found: "!DB_PATH!". Create a new library there? [y/N]: "
if /I not "!DB_CREATE_CHOICE!"=="y" (
    endlocal
    goto :database_required
)
endlocal
set "DB_CREATE=1"
echo.
exit /b 0

:prompt_mode
echo Choose server mode:
echo   1. Local only     http://127.0.0.1:%FRONTEND_PORT%/
echo   2. Local network  http://^<this-computer-lan-ip^>:%FRONTEND_PORT%/
echo.
set "MODE_CHOICE="
set /p "MODE_CHOICE=Mode [1/2, default 1]: "
if /I "%MODE_CHOICE%"=="2" goto :prompt_lan_selected
if /I "%MODE_CHOICE%"=="lan" goto :prompt_lan_selected
if /I "%MODE_CHOICE%"=="network" goto :prompt_lan_selected
set "MODE=local"
exit /b 0

:prompt_lan_selected
set "MODE=lan"
exit /b 0

:detect_lan_ip
set "LAN_IP="
for /f "usebackq delims=" %%I in (`powershell -NoProfile -ExecutionPolicy Bypass -Command "$addresses = Get-NetIPAddress -AddressFamily IPv4; foreach ($address in $addresses) { if ($address.IPAddress -notlike '127.*' -and $address.IPAddress -notlike '169.254.*') { $address.IPAddress; break } }"`) do set "LAN_IP=%%I"
exit /b 0

:usage
echo Usage:
echo   run_server.cmd
echo   run_server.cmd local [dj-sim serve options]
echo   run_server.cmd lan [dj-sim serve options]
echo.
echo Examples:
echo   run_server.cmd
echo   run_server.cmd local --db "C:\path\selected.sqlite"
echo   run_server.cmd lan --db "C:\path\selected.sqlite"
echo   run_server.cmd local --db "C:\path\new.sqlite" --create
echo   run_server.cmd local --help
echo.
echo With no arguments, the launcher looks in "%DB_DIR%" first.
echo If it finds one or more .sqlite databases there, it lists them and asks
echo which one to open. If none are found, it asks for a database name or path.
echo A name without a folder means a library in "%DB_DIR%", and a name
echo without an extension gets .sqlite. Type a name or path to open an existing
echo library, or confirm to create a new one when the file does not exist.
echo Anything but "y" cancels creation.
echo Empty input opens "%DEFAULT_DB_PATH%" and creates it when it does not exist.
echo It then asks whether to start in local or LAN mode.
echo Explicit local or lan commands use only the arguments you provide.
exit /b 0

:setup_error
echo.
exit /b 1

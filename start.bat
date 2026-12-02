@echo off
setlocal
pushd "%~dp0" || (
    echo Could not open the Nice Books project directory.
    pause
    exit /b 1
)

call pnpm run dev --port 4321
set "exitCode=%errorlevel%"
popd

if "%exitCode%"=="0" exit /b 0
echo Nice Books dev server exited with code %exitCode%.
pause
exit /b %exitCode%

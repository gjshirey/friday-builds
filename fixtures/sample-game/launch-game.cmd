@echo off
setlocal DisableDelayedExpansion
set "FRIDAY_FIXTURE_RECEIPT=%~dp0last-launch.json"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command "$receipt = @{ gameId = '@GAME_ID@'; version = '@VERSION@'; launchedAt = [DateTimeOffset]::UtcNow.ToString('o') }; $receipt | ConvertTo-Json -Compress | Set-Content -LiteralPath $env:FRIDAY_FIXTURE_RECEIPT -Encoding Ascii -ErrorAction Stop"
if errorlevel 1 exit /b 1
if "%FRIDAY_BUILDS_HEADLESS%"=="1" exit /b 0
start "" "%~dp0game.html"
exit /b %errorlevel%

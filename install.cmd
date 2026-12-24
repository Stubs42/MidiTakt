@echo off
rem MidiTakt: fetch what it needs and build it. Run it once, and again after an update.
cd /d "%~dp0"
set NODEMAJOR=0
for /f %%v in ('node -p "parseInt(process.versions.node)" 2^>nul') do set NODEMAJOR=%%v
if %NODEMAJOR% LSS 24 (
  echo MidiTakt needs Node.js 24 or newer. Install it from https://nodejs.org/ and run install.cmd again.
  pause
  exit /b 1
)
call npm ci || goto failed
call npm run build || goto failed
echo.
echo Done. Start MidiTakt with start.cmd and open http://127.0.0.1:8070/
pause
exit /b 0
:failed
echo The installation did not finish; see the messages above.
pause
exit /b 1

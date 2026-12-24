@echo off
rem MidiTakt: start the server (it plays the MIDI) and open http://127.0.0.1:8070/ in your browser. Stop it with Ctrl+C.
rem For other screens on your network: set HOST=0.0.0.0 before starting; another port: set PORT=8090
cd /d "%~dp0"
set ENGINE=server
call npm run app

#!/bin/sh
# MidiTakt: start the server (it plays the MIDI) and open http://127.0.0.1:8070/ in your browser. Stop it with Ctrl+C.
# For other screens on your network: HOST=0.0.0.0 ./start.sh   — another port: PORT=8090 ./start.sh
cd "$(dirname "$0")"
ENGINE=server exec npm run app

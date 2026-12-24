# Installing MidiTakt

## 1. Node.js

MidiTakt needs **Node.js 24 or newer**.

- **Windows:** download the LTS installer from <https://nodejs.org/> and run it (the defaults are fine).
- **Linux:** from your distribution if it has version 24, or with [nvm](https://github.com/nvm-sh/nvm): `nvm install 24`.

Check it in a terminal: `node -v` prints `v24…` or higher.

## 2. The folder

Either `git clone <the address of the repository> MidiTakt`, or download the repository as a zip and unpack it. Keep the folder where it is: it holds the app and is where you start it.

## 3. Install

In the folder:

- **Linux:** `./install.sh`
- **Windows:** double-click `install.cmd` (or run it in a terminal)

It checks Node.js, fetches what MidiTakt needs (`npm ci`) and builds it (`npm run build`). Run it again after every update of the folder (`git pull`, or a new zip).

The two packages for MIDI (`@julusian/midi` and `koffi`) run an install step of their own; `package.json` allows exactly these versions (`allowScripts`). If you update either of them yourself, npm asks again: run `npm install-scripts approve --all` once.

## 4. Start

- **Linux:** `./start.sh`
- **Windows:** double-click `start.cmd`

Then open **http://127.0.0.1:8070/** in Chrome, Edge or Brave. The header shows `MIDI ✓` and how many inputs and outputs it found. Stop MidiTakt with **Ctrl+C** in its terminal (or close the window on Windows).

The start scripts run MidiTakt with `ENGINE=server`: the server plays the MIDI, the browser only shows it. That is steadier — a busy page cannot make the notes stumble, and the music goes on when you reload or close the tab. Without it (`npm run app`) the browser does the MIDI itself and asks once whether the page may use MIDI devices.

## Other screens on your network

One computer runs MidiTakt, and other screens (a laptop, a tablet) open the same project and play along.

- **Linux:** `HOST=0.0.0.0 ./start.sh`
- **Windows:** in a terminal in the folder: `set HOST=0.0.0.0` then `start.cmd`

On the other screen open `http://<the address of the first computer>:8070/`. The address: `hostname -I` on Linux, `ipconfig` on Windows (the IPv4 address). Windows asks once whether Node.js may be reached on the network: allow it for private networks.

To use a MIDI device plugged into another screen, see *Playing together ▸ Remote devices* in the docs.

## Another port

MidiTakt uses port 8070. For another: `PORT=8090 ./start.sh` (Linux), or `set PORT=8090` before `start.cmd` (Windows).

## MIDI on Windows

- Use the start scripts (`ENGINE=server`): with the server playing, a device that goes away just stops, and plays again when it comes back.
- MidiTakt asks Windows for a 1 ms timer; its terminal says `timing: 1 ms asked of Windows`.
- When a device is unplugged the terminal prints `MidiOutWinMM … MMRESULT` lines: that is expected.
- **Restart server** in the header ends the server and starts it again — for example when a device that was switched off does not come back.
- A device plugged into another USB socket may get no MIDI port from Windows at all. Then, in PowerShell as administrator, `Restart-Service midisrv -Force`, then **Restart server** in MidiTakt; else move the cable back, or restart Windows.

## Updating

Stop MidiTakt, update the folder (`git pull`, or unpack the new zip over it), run the install script again, start it again. Your projects are files you saved yourself; the server also keeps the project it plays in `~/.miditakt/` (on Windows in your user folder).

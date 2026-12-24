# MidiTakt

MidiTakt is a MIDI sequencer and modulation rack. It makes no sound of its own: it plays your synthesizers, drum machines and samplers over MIDI. You build it like a modular synth, from modules in a row joined by cables — clocks, step sequencers, chord progressions, arpeggiators, voices, mixers, modulators — and several screens on your network can play the same project together.

It runs on your own computer: a small server, started from a terminal, gives the app to your browser. Nothing goes to the internet.

## What you need

- **Node.js 24** or newer — <https://nodejs.org/>
- a Chromium browser (Chrome, Edge or Brave)
- MIDI devices, over USB or a MIDI interface

## Install and start

Get the folder (`git clone`, or download it as a zip and unpack it), then in that folder:

| | Linux | Windows |
| --- | --- | --- |
| once, and after an update | `./install.sh` | double-click `install.cmd` |
| start | `./start.sh` | double-click `start.cmd` |

Then open **http://127.0.0.1:8070/**. Stop it with Ctrl+C in its terminal. [INSTALL.md](INSTALL.md) has the details: other screens, another port, MIDI on Windows.

## The documentation

The app's **Docs** link in its header opens the documentation: a first patch in five steps, how to work in MidiTakt, lanes and steps, example patches, playing together, and a page for every module. The pages are built with the app (`web/docs/index.html`).

## Licence

MidiTakt is © Dieter Stubler, under the [PolyForm Noncommercial License 1.0.0](LICENSE): you may use, change and share it for any noncommercial purpose. Commercial use is not allowed. Parts of it come from others under their own terms: see [CREDITS.md](CREDITS.md).

Changes sent by others can be taken in only with their written agreement that the author may also use them commercially.

## For developers

`npm test` runs the tests, `npm run build` builds the page and the docs, `npm run dev` rebuilds and reloads while you work. The docs are written in `docs/user/` (Markdown); their pictures are made with `npm run docs:pictures`.

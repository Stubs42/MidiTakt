# MIDI: ports and the Monitor

## The ports

The **MIDI** button in the header shows what was found: `MIDI ✓ 3 in · 4 out`. Click it to look again, after you plug a device in. **Project ▾ › Application › MIDI ports** shows the same.

The ports are chosen **in the modules**, not in a setup page:

- a **MIDI in** listens to one input device, on a channel;
- a **MIDI out** plays one output device on a channel;
- a **Clock** runs on its own (*internal*) or follows the clock and start/stop of an input device.

With the engine in the server, a device that is unplugged or switched off plays again when it comes back. **Restart server** in the header helps one that does not come back by itself.

## Devices of other screens

With several screens, a keyboard or a synth on **another** computer can be part of the patch: **Project ▸ Remote devices**. A remote device is a name the modules can pick like a port; each screen says which of its own MIDI ports feed it or play it (**Use this screen's MIDI** first, so the browser lets the page use them). See [Running MidiTakt](../start/running.md) for the Chrome setting this needs.

## The Monitor

**Monitor** in the header opens a list of the MIDI that comes in and goes out, with times: notes, controllers, clock. Use it when nothing sounds (are notes going out?), or to see what a controller sends.

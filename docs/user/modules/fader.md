# Fader

Fades a value in and out over a number of beats: for a volume CC that brings a part in over four bars and takes it out again. A press toggles it; a key held keeps it open.

## How to use it

Cable `level` to a CC row of a MIDI out (CC 7, volume). Set **beats in** and **beats out** (quarter notes; 0 is at once) and the two ends **max** and **min**. Then:

- click **toggle** (or send it an event): it fades in, the next press fades out.
- hold **gate** (or a gate on it): it fades in while held and out when let go.
- **loop** on: a finished fade in turns into the fade out, so a gate held makes it go in and out like an LFO.

With the Clock's `clock` on `clock` the beats follow its tempo; else 120 bpm. The display shows the level between min (red) and max (green). min above max makes the fade run downwards.

{{reference}}

## Reference notes
- **toggle**: the button (or an event): fade in, the next one fade out.
- **in gate**: the button held (or a gate): fades in while high, out when low.
- **clock**: the ticks of a Clock: the beats follow its tempo. Not connected: 120 bpm.
- **beats in**: how long the fade in takes, in quarter notes (0 … 128; 0 at once).
- **beats out**: how long the fade out takes.
- **max**: the level at the top (0 … 127).
- **min**: the level at the bottom.
- **loop**: on, a finished fade in turns into the fade out.
- **level**: the value of the fade.

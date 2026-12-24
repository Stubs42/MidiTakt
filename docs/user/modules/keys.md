# Keys

A keyboard on the screen. Play notes with the mouse or a finger, or latch a chord so it holds by itself.

## How to use it

Its `gate`, `pitch` and `velocity` work like a MIDI in's: put a MIDI out after it, or the modules that change notes in between. Widen the module (drag its right edge) for more octaves.

- **Shift + click** latches a key: it stays down until you latch it off. On a touch screen quick taps play the keys; latch with **latch**.
- **latch** on: every press latches.
- **velocity**: a fixed velocity, or *by height*: the top of a key is soft, the bottom loud.
- **Notes in**: cable the `pitch`, `gate` and `velocity` of a MIDI in or a sequencer into its inputs (by hand: they never connect by themselves). Every note that comes in plays its key as if you pressed it: the key lights, and the note goes out with the keys you play, with its own velocity. Use it to see what a sequencer plays, or to play along on top of it.

{{reference}}

## Reference notes
- **octave**: the octave of the lowest key shown.
- **velocity**: the velocity of a key: *fixed* at the knob's value, or *by height* where you press it.
- **latch**: on, a press latches the key until it is pressed again.
- **in pitch**: notes to play on the keyboard (connected by hand).
- **in gate**: which of those notes are down: a voice with a high gate plays its key.
- **in velocity**: their velocities. Not connected: 100.
- **out gate**: high for each key that is down, latched or played by a note that comes in, one voice per key, lowest first.
- **out pitch**: the note of each of those keys.
- **out velocity**: the velocity of each of those keys (a key you press keeps its own).

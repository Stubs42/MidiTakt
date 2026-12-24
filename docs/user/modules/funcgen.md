# Function

A function generator: envelope and LFO in one module. It draws a curve of points (an envelope, or any curve of your own) or a wave (sine, triangle, square), and its output follows it. **An LFO is an envelope that repeats.**

## How to use it

**As an envelope:** cable a gate into `gate` (it finds a MIDI in by itself) and `out` to a CC of a MIDI out, a filter cutoff for example. A new Function is an ADSR: attack, decay, a held sustain point, release. While any gate is high the curve waits at the sustain point; when the gates fall it runs on to its end.

**As an LFO:** set **play** to *loop* and **restart** to *free*: the curve, or a wave from the shape button, runs round and round by itself.

**Editing the points** (shape *points*): drag a point up and down for its level, and sideways between its neighbours. Drag the last point to the side to make the curve longer. A double click adds a point, or removes the one it is on. The right mouse button on a point: remove it, make it the **sustain point** (the curve waits there while a gate is held), or a **step point**. On the curve: add a point there; normalize.

**Played by steps:** with a cable on `step` each rise runs the curve to the next step point, where it waits; `reset` goes back to the first point.

**Time:** with the Clock's `clock` on `clock` the times are **synced** (in 128ths of a whole note, so they follow the tempo); else in milliseconds. *slow* (module menu) counts in quarter notes or in seconds, for LFOs that take minutes.

The output is always 0 … 100 %; put an Attenuator after it for the depth or a swing around the middle.

{{reference}}

## Reference notes
- **gate**: the notes: the sustain is held while any gate is high; a rise starts the curve, as *restart* says.
- **in reset**: a rise starts the curve again.
- **in step**: when connected, each rise runs the curve to the next step point (gate and sustain do nothing then).
- **clock**: the ticks of a Clock: the times are synced. Not connected: milliseconds.
- **length**: the time of one round: the length of the curve of points, or the period of a wave.
- **skew**: bends time round the middle: a triangle becomes a saw, a square's pulse gets narrow or wide; a curve takes more time for its first half (above 0) or its second.
- **phase**: where in its cycle a wave starts (−180° … +180°; waves only).
- **decay**: points only: how long a held sustain takes to fall away (the largest value: never).
- **shape**: *points*, *sine*, *triangle* or *square*.
- **time**: *synced* (with a clock) or *ms*; and the slow forms, *slow sync* (quarter notes) and *slow s* (seconds).
- **restart**: *free* (a gate does not restart it), *new gate* (the first gate after all were low), *each gate*.
- **play**: *one-shot* (one round, then it rests) or *loop* (round after round).
- **out**: the level of the curve, 0 … 100 %.
- **loop**: an event when the sustain loop or the repeat begins again.
- **end**: an event when the curve has ended.
- **out step**: the `step` input, passed on.
- **out reset**: the `reset` input, passed on.

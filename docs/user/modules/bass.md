# Bass

Takes the **lowest note** of a chord: one pitch, one gate and one velocity out. Feed it the chords of a Progress, a Harmony or your left hand, and it gives a bass line that follows them.

## How to use it

Cable the `pitch`, `gate` and `velocity` of the chords into it and its outputs on to a MIDI out (often through an Oct, to put the bass an octave or two down). Only voices with a high gate count. It has no controls. When the lowest note changes while a gate stays high, the pitch moves without a new gate (legato); without a `gate` cable all voices count.

The slots can be renamed, to take the lowest of another bus.

{{reference}}

## Reference notes
- **in pitch**: the notes of the chord.
- **in gate**: which voices are on; only those count.
- **in velocity**: the velocities; the velocity of the voice that goes out goes with it.
- **out pitch**: the lowest note that is on.
- **out gate**: one gate, high while a voice is on; low with none, and the pitch then stays the last one.
- **out velocity**: the velocity of the lowest note.

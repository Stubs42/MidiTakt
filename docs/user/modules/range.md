# Range

Lets only the notes between two keys pass. Use it to split a keyboard between two Tracks, or to keep a part in its register.

## How to use it

Put it into the chain with its `gate` and `pitch` (and `velocity`, which passes unchanged). Set **from** and **to**: the notes from `from` up to `to` (both included) play; the gate of every other note goes low, so it is not heard. Which knob is the lower one does not matter.

For a split: two Tracks get the same MIDI in; one Range is *from* C0 *to* B2, the other *from* C3 up.

{{reference}}

## Reference notes
- **in gate**: the gates of the notes.
- **in pitch**: the notes.
- **in velocity**: the velocities of the notes.
- **from**: the lowest note that passes (C3 when you add one).
- **to**: the highest note that passes.
- **out gate**: the gates; low for every note outside the range.
- **out pitch**: the notes, unchanged.
- **out velocity**: the velocities, unchanged.

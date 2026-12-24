# Transposer

Moves notes up or down: by semitones, or by steps inside a scale so that the line stays in its key. With a played **control pitch** it follows a keyboard, as a transpose key on a sequencer does.

## How to use it

Put it in a pitch chain. Pick the **method** with its button and set **amount**:

- **semitone**: the notes move by `amount` semitones, nothing else.
- **in scale**: they move by `amount` semitones and then down into the scale on `scale`.
- **degrees**: they are first taken into the scale, then moved by `amount` notes of the scale (amount 2 in C major: C → E, D → F).
- **C major**: the shift comes from the note held on `transpose`, counted on the white keys: C4 is 0, D4 is 1, … the next C is 7; a black key counts as the white key below it.
- **matching**: the shift is the place of the held `transpose` note in the scale, counted from its root. Same keys, other root, other shift.

For the last two cable the pitch of a Track you play (MIDI in, Keys) into `transpose`. The lowest note held counts; when you let go, the last shift stays.

Without a `scale` cable the scale is chromatic and all methods count in semitones. A result outside the MIDI range moves back by whole octaves.

{{reference}}

## Reference notes
- **in pitch**: the notes to move.
- **gate**: which voices are on; a voice that is off keeps its pitch. Not connected: all voices are on.
- **scale**: the notes of the scale, any octave; its lowest note is the root for *matching*. Not connected: chromatic.
- **root**: the root for *matching* instead of the lowest note of the scale (the lowest note held counts).
- **transpose**: the control note of *C major* and *matching*; the lowest note held counts, none held keeps the last shift.
- **amount**: how far to move: semitones for *semitone* and *in scale*, scale notes for *degrees* (−72 … +72). Hidden for the two control methods.
- **method**: semitone, in scale, degrees, C major or matching (see above).
- **zero**: where *matching* has no shift: the root in the octave from C4 up, or the root note in its own octave (module menu).
- **out pitch**: the moved notes.

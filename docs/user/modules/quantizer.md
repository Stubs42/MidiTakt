# Quantizer

Keeps notes in a **scale**: a note outside the scale goes to the nearest note of it. With a **span** it does more: it draws a note of the scale near the incoming one, so a fixed line turns into a melody that wanders around it, always in the scale.

## How to use it

Put it in a pitch chain between the source (a Turing, a Sequencer, MIDI in) and the MIDI out. Cable the `pitch` of a **Scale** (or a Harmony's scale, a Progress) into its `scale`. Without a scale cable the notes pass unchanged.

- **span 0**: plain quantizing. A note between two scale notes goes down to the lower one when both are as near.
- **span above 0**: every new note is drawn from the scale notes within ± span semitones. The curve above the knobs shows how likely each distance is; **rise** shapes it (100 % flat, lower values favour the centre).
- Cable a Scale's `weights` into `weights` to make some scale notes more likely than others. **GRAB** (module menu) takes a scale note with a weight of 100 % within the span whenever there is one, without a draw.
- A cable into `seed` (a Random's value) makes the draws repeat: the same seed and the same note give the same result.

{{reference}}

## Reference notes
- **in pitch**: the notes to quantize, one or more voices.
- **gate**: which voices are on; a voice that is off keeps its pitch. A rise of the gate is a new draw. Not connected: all voices are on, and a draw lasts while the pitch stays.
- **scale**: the notes of the scale, in any octave (a Scale, Harmony, Progress, or a published MIDI in). Its root does not matter: C major and A minor are the same keys. Not connected: notes pass.
- **weights**: one weight for each note of the scale (a Scale's `weights`). Not connected: all are equal.
- **seed**: the number the draws come from. Not connected: the draws are free and never repeat.
- **span**: how far a drawn note may be from the incoming one (0 … 12 semitones). 0: no draw, plain quantizing.
- **rise**: the shape of the curve over the span: 100 % every note in the span is as likely, 0 only the centre.
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **GRAB**: on, with a span, a scale note with a weight of 100 % is taken (the nearest of them) and the others are ignored.
- **out pitch**: the quantized notes.

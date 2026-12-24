# Chords and a melody

One Track plays chords from a **Progress** through a **Voice**. A second Track plays a melody from a **Turing** that a **Quantizer** keeps on the notes of the chord that plays now.

## The chords

1. **Publish** the Clock's `clock` at the top, as in [A drum groove](drums.md).
2. Add a **Progress** and cable its `step` to the published `clock`; **div** 96 is a chord a bar (24 ticks to a quarter, four quarters). Pick a **root** and a **mode**, then type four chords into the chord row, each followed by Enter: `Am`, `F`, `C`, `G`.
3. Add a **Voice**. Its `scale`, `chord pos` and `center` find the Progress's `child scale`, `chord positions` and `center` by name. Set **octaves** to *nearest* and switch **lead** on: each chord moves as little as it can from the one before.
4. Add a **MIDI out** for a pad sound, and cable `Voice.chord → MIDI out.pitch` and `Voice.gates → MIDI out.gate`.
5. Add a **Publish** after the Progress and publish its `child scale` and `child weights`, so the Track below can read them.

## The melody

1. Add a Track below (**+ Track**). Add a **Turing** with two lanes: lane 1 *pitch* in a range of an octave and a half, lane 2 *gated*, and **randomize** them.
2. Add a **Quantizer** after it. Its `pitch` takes the Turing's lane by itself; cable its `scale` to the published `child scale` and its `weights` to `child weights` (**connect to ▸ Published**).
3. Turn the Quantizer's **span** to 3 or 4: each note is drawn near the Turing's note, mostly from the notes of the chord (they weigh 100) and less often from the rest of its scale.
4. Add a **MIDI out** for a lead sound. Its `pitch` takes the Quantizer's; cable its `gate` to the Turing's gate lane.

Now the melody changes with the chords: over the F it favours F, A and C, over the G it favours G, B and D.

## Further

- Free some steps of the Progress (click their numbers) and turn **span** up: every round may play another chord there, and the melody follows it.
- Use `mother scale` and `mother weights` instead for a melody that keeps to the home whatever the chord.
- In a third Track, a **Bass** fed with the published `child chord` (pitch) and `chord gates` (gate) takes the lowest note of each chord; an **Oct** after it puts it down an octave or two.

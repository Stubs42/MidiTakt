# Scale

A small keyboard of one octave, standing on its side: the keys that are down are a **scale** or a **chord**. It plays nothing by itself; its `pitch` is the material for a **Quantizer** (keep notes in the scale), **Harmony** or **Concat**.

## How to use it

Click the keys of your scale; the lowest key down is its root. C major is set when you add one. Cable its `pitch` into a Quantizer's `scale`.

- A click holds a key while you hold it; **Shift + click** (or **latch** on, the way to latch on a touch screen) keeps it down.
- **weights** (module menu): each key gets a field, how likely it is (0 … 100 %). A Quantizer that reads `weights` picks likely notes more often.
- **monophonic**: one key at a time.
- **Notes in**: cable the `pitch`, `gate` and `velocity` of a MIDI in into its inputs (by hand: they never connect by themselves). A note that comes in holds down the key of its name, whatever its octave, as if you pressed it: play a chord on your keyboard and it is the scale while you hold it.

{{reference}}

## Reference notes
- **C**: the weight of C, when the weights are on (0 … 100 %).
- **C♯**: the weight of C♯.
- **D**: the weight of D.
- **D♯**: the weight of D♯.
- **E**: the weight of E.
- **F**: the weight of F.
- **F♯**: the weight of F♯.
- **G**: the weight of G.
- **G♯**: the weight of G♯.
- **A**: the weight of A.
- **A♯**: the weight of A♯.
- **B**: the weight of B.
- **octave**: the octave of the keyboard (its C).
- **weights**: on, every key has a weight field, and the module has a `weights` output.
- **latch**: on, a click keeps a key down until it is clicked again.
- **monophonic**: on, only one key is down at a time.
- **in pitch**: notes that hold keys down (connected by hand); a note holds the key of its name.
- **in gate**: which of those notes are down: a voice with a high gate holds its key.
- **in velocity**: their velocities. Not connected: 100.
- **out gate**: high for every key that is down, one voice per key.
- **out pitch**: the notes of the keys that are down, in the octave of the module, lowest first: the scale.
- **out velocity**: 100 for a key down on the screen, the velocity of the note for a key held by a note that comes in.

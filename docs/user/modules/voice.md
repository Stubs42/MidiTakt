# Voice

Voices the chord of a **Harmony** (or a Progress): which places of the scale sound in which octave, with inversions, spread and voice leading. Sixteen memory slots hold sixteen voicings. Each Track can voice the same chord in its own way.

## How to use it

Cable from the Harmony: a scale (`child scale`) into `scale`, `chord positions` into `chord pos` and `center` into `center`. Then `chord` and `gates` into a MIDI out's `pitch` and `gate`: the chord plays as voices.

**The editor** (two columns of eight rows): each row is a **place** in the scale (1 the tonic, 3 the third, 9 the ninth) and an **octave**; beside it the pitch that comes out now. A place can be in several rows (doubled); a place that is not in a row does not sound. Only places that are in the chord sound. A new voicing lists every note of the scale once, plus 9, 11 and 13.

**The memory slots** on the left: click one to play and edit it; a number on `voicing` selects it from outside.

**The stages**, in the order of the controls:

1. **octaves**: *all* every row sounds; *nearest* each chord place sounds once, in the octave nearest to the center.
2. **inversion** (positive lifts the lowest notes an octave, negative lowers the highest) or **lead** (voice leading: the inversion that moves the least from the chord before).
3. **spread**: close, drop 2, drop 3, open.
4. **range**: how many octaves a note may move away from its home pitch (off: no limit), around the **center**.

{{reference}}

## Reference notes
- **scale**: the scale from the tonic up (a Harmony's child or mother scale).
- **chord pos**: the places of the chord (a Harmony's `chord positions`).
- **voicing**: the number of the memory slot to play (1 … 16). Not connected: the slot you clicked.
- **in center**: the pitch center (a Harmony's `center`). Not connected: the center field.
- **slot**: the selected voicing (1 … 16).
- **inversion**: positive lifts the lowest notes an octave, negative lowers the highest (not while lead is on).
- **spread**: close, drop 2, drop 3 or open.
- **range**: how many octaves a stage may move a note from its home pitch (0: off).
- **center**: the pitch center, a note: octave 0 of the editor and the target of *nearest*.
- **octaves**: *all* (every row sounds) or *nearest* (each place once, nearest to the center).
- **lead**: on, voice leading chooses the inversion that moves the least.
- **chord**: the voiced chord, a list of pitches.
- **gates**: one high gate for each pitch of the chord.

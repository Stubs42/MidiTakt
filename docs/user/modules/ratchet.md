# Ratchet

Plays a note as several quick hits: a stretch of time (one to sixteen sixteenths) divided into equal hits, each with its gate length, rising or falling in velocity. Drum rolls, trills of one note, stutters.

## How to use it

Put it after the note source; `pitch`, `gate` and `velocity` find their cables by themselves, and `bpm` the Clock's tempo (without it 120 bpm). Turn **ratchets** up: 1 is two hits, 7 is eight. **length** is how much time they share; **gate len** how much of its share each hit sounds; **ramp** makes them rise to the note's velocity or fall from it.

The four list inputs give every voice its own value, by voice index: a Turing lane on `counts` gives every step another number of hits.

{{reference}}

## Reference notes
- **in pitch**: the notes.
- **in gate**: their gates; each rise starts the hits.
- **in velocity**: the velocity of the loudest hit.
- **bpm**: the tempo of a Clock. Not connected: 120 bpm.
- **lengths**: a length for each voice (in sixteenths, the number it carries).
- **counts**: a number of ratchets for each voice.
- **gates**: a gate length for each voice.
- **ramps**: a ramp for each voice.
- **length**: the time that is divided into the hits, 1 … 16 sixteenths.
- **ratchets**: how many extra hits: 0 passes the note as it is, *n* gives *n* + 1 hits (up to 8).
- **gate len**: how much of its share of the length each hit sounds.
- **ramp**: the velocity along the hits: above 0 they rise to the note's velocity, below 0 they fall from it.
- **out pitch**: the notes.
- **out gate**: the hits.
- **out velocity**: the velocity of each hit.

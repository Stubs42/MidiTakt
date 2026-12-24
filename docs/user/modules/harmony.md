# Harmony

The harmony of a project in one module, after OrangeLine's MOTHER: a **root**, up to twelve **scales** with a **weight** for every note, a **child** (the mode: the scale seen from another of its notes) and up to twelve **chords**. It plays nothing: its scales and chords are material for Quantizers, Voices, Arps and Transposers, so every part follows the same harmony.

## How to use it

Put it in a Track without a MIDI out (the Track with the Clock is a good place) and publish its outputs, or cable them to the modules that need them: `child scale` into a Quantizer's `scale` and `child weights` into its `weights`; `child chord` and `chord gates` into a MIDI out for a pad; `chord positions`, a scale and `center` into a Voice.

**The three sections**, side by side:

- **Knobs and fields**: **scale** (which of the twelve), **root** (a note name: drag or type it), **child** (the mode, 0 … 11), **chord** (which of the twelve), **center** (the pitch every scale and chord is placed around), **child mode** (how the child is read).
- **The scale**: its keys, with the name of the scale as seen from the child above them (C major with the child D says *Dorian*). Click the name (while the child is 0) to set the notes to a scale from the list. The notes can be changed only while the child is 0; the root is always on. Beside each key its **weight**.
- **The chord**: the notes of the chord type and its name (*Cm7*); click the name to load one from the list.

**Child**: choosing a child never changes which notes are valid, only the tonic, the weights and the chord built on it. Each child of each scale has weights of its own. **DNA** (module menu, on to begin with): a weight left at exactly 50 % in a child takes the weight of the mother scale at the same place, so a child sounds like its mother until you give it weights of its own.

**Played from a keyboard:** a cable on `control` (a MIDI in's pitch) sets everything by keys: four octaves from the **control octave** (module menu) up are scale, root, child and chord, and the note name in that octave is the value. With **follow** on, the knobs show what the keyboard set. A cable on `pitch`, `gate` and `velocity` plays the scale itself: the held keys are the scale, their velocities its weights, the lowest key its root.

`scale change` and `chord change` are events when the scale or the chord changes: a reset for an Arp.

{{reference}}

## Reference notes
- **control**: a pitch cable (a keyboard, a sequencer's control voice): the octave of a new key says scale, root, child or chord, its note name the value.
- **in pitch**: a scale that is played: the held keys are the mother scale, the lowest key its root (connected by hand).
- **in gate**: which of those keys are held. Not connected: all of them.
- **in velocity**: their velocities, the weights. Not connected: 50 %.
- **scale**: which of the twelve scales (1 … 12).
- **child**: the mode: which note of the scale is the tonic (0 … 11; 0 is the mother scale).
- **chord**: which of the twelve chords (1 … 12).
- **base**: the octave of the first part of `control` (the scale); root, child and chord are the octaves above (module menu: *control octave*).
- **root**: the root, a note name.
- **center**: the pitch center: every scale and chord that comes out lies in the octave from its tonic up that contains this note (G4 to begin with).
- **child mode**: how the value of the child is read: *semitones*, *degrees*, *pitch C*, *pitch match* (the methods of the Transposer).
- **follow**: with `control` connected: on, the knobs and editors show what is active; off, the knobs only choose what the editors show.
- **DNA**: on, a weight of exactly 50 % in a child is taken from the mother scale.
- **mother scale**: the notes of the scale from the root up.
- **mother weights**: their weights.
- **mother chord**: the chord built on the root.
- **child scale**: the notes of the scale from the child's tonic up.
- **child weights**: their weights in the child.
- **child chord**: the chord built on the child's tonic.
- **chord gates**: one high gate for each note of the chord: with a chord on a MIDI out's pitch it plays as voices.
- **chord positions**: the places of the chord in the scale (from 1), for a Voice.
- **out center**: the pitch center, for a Voice.
- **scale change**: an event when the scale, the root or the child changes.
- **chord change**: an event when the chord changes.

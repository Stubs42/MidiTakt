# Delay

Delays values, each voice by its own amount: for **swing** and micro-timing. A gate that comes later makes its note later.

## How to use it

Put it into a Track's chain and name its pairs after what they delay: `in 1` → `gate`, and its out takes the same name, so the module sits in the gate bus. Add a pair with the + slot for `pitch` or `velocity` when they should move with the gate.

- **delay** is a share of one **sixteenth note** at the tempo on `bpm` (100 % a whole sixteenth); without a `bpm` cable a share of one second.
- A cable into `delays` gives every voice its own delay, by voice index: one voice late, another on time. Delay every second step for a swing.

{{reference}}

## Reference notes
- **in n**: a value to delay (`in 1` … `in 4`); rename it to sit in a bus.
- **delays**: one delay for each voice (0 … 127 of a sixteenth); a shorter list repeats its last value. Not connected: the knob for all.
- **bpm**: the tempo of a Clock. Not connected: the delay counts in milliseconds (100 % = 1 s).
- **delay**: how late, as a share of a sixteenth note (or of a second without a tempo).
- **out n**: the delayed value of the pair.

# Repeat

A beat repeat: while its button is held, the last stretch of its inputs plays again and again; let go and the live input is back. It records all the time, so a press never waits.

## How to use it

Name its pairs after what they repeat (`in 1` → `gate`, a second pair `pitch`, …) and set them to auto, so the module sits in those buses. Add pairs with the + slot (up to ten).

The length of the stretch:

- with a **trigger** (the `step` of a Turing or a Head finds it by itself): **steps**, counted in the trigger's steps. A press lands on the nearest step.
- without a trigger but with a **bpm** cable: **time** in sixteenth notes.
- with neither: **time** in milliseconds.

Hold **repeat** to repeat; a cable on it (a gate) works the same. Two Repeats after one another nest: the first passes `trigger` and `bpm` on to the second.

{{reference}}

## Reference notes
- **in n**: a value to record and repeat (`in 1` … `in 10`); rename it to sit in a bus.
- **in trigger**: the beat: the inputs are recorded at its steps and the time counts in them. Not connected: every change is recorded when it happens.
- **in bpm**: the tempo of a Clock, for a time in sixteenths.
- **in repeat**: held (or high), the last stretch plays again and again.
- **steps**: with a trigger: the length in its steps (1 … 64).
- **time**: with a tempo: the length in sixteenth notes (1 … 64; thirty-seconds with the step unit 1/32); with neither a tempo nor a trigger in milliseconds (50 ms … 4 s).
- **repeat**: the button: held, the loop plays.
- **step unit**: whether time counts in 1/16 or 1/32 notes.
- **out n**: the value of the pair: live, or the repeat while the button is held.
- **out trigger**: the trigger, passed on to a next Repeat.
- **out bpm**: the tempo, passed on.

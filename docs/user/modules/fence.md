# Fence

Keeps a value inside a range, after OrangeLine's FENCE. A note above **high** moves down by octaves until it is in the range, a note below **low** moves up: it keeps its name, only its octave changes. In **raw** mode it fences any value (a CC, a velocity) by a step of your choice.

## How to use it

Put it in a pitch chain and set **high** and **low**. Notes from a source over the whole keyboard now all land between the two.

- **link** (the button under the knobs): *none* the knobs are on their own; *range* they move together and the width stays; *center* the top knob is the middle of the range and the lower one its spread.
- **fallback**: a range narrower than an octave may have no note of a name. Such a note then goes to the nearest note of the fallback's name.
- **random octave** (module menu): a note goes to *any* octave of its name in the range, each as likely, instead of the nearest. Without it, notes that come from far above all land in the top octave of the range. While random octave is on the module has a `seed` input.
- **changed** gives a pulse whenever the output changes, to trigger something else.
- Renaming the slots (`pitch` → `velocity`) moves the module into another bus.

{{reference}}

## Reference notes
- **in pitch**: what is fenced, a note or any value; each voice by itself.
- **step**: with a cable the input is taken only at its events and held in between (sample and hold). It finds the `step` of a Turing or a Head on its left by itself.
- **seed**: the number the random octaves come from (only while random octave is on). 0 or not connected: free draws; another number gives the same octaves from every start on.
- **low**: the bottom of the range (a note, or a value in raw mode). In the link *center* it is the spread: half the width of the range.
- **high**: the top of the range. In the link *center* it is the middle of the range.
- **fallback**: quantized: the note name a note takes when the range has none of its own (C … B). Raw: the step by which a value comes back into the range (1 clamps it).
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **mode**: *quantized* (notes, moved by octaves) or *raw* (values, moved by the step).
- **values**: raw only: 7 bit (0 … 127) or 14 bit (0 … 16383) knobs.
- **link**: *none*, *range* (both knobs move together) or *center* (middle and spread).
- **changed**: what the `changed` output gives: a *pulse*, or a gate that is high and *dips* for a moment.
- **random octave**: on, a note takes one of the octaves of its name in the range at random, each as likely (quantized only).
- **knobs**: what the knobs are, made from mode, values and link; it is set by them, not by hand.
- **out pitch**: the fenced value.
- **out changed**: a pulse whenever the output changes (or a dip, see *changed*).

# Publish

Gives outputs of this Track a **name** that the Tracks **below** can use. It changes nothing; it only names.

## How to use it

Click its **+** slot (or **publish an output** in its menu) and pick an output of a module at its left: it becomes a row with the output's name. Click the row's name to give it another one. Every Track below then finds it: an input on auto takes it as it takes a name at its left, and **connect to ▸ Published** lists it.

Typical: publish the Clock's `clock` and `bpm` once at the top, a Scale's `pitch` for every Quantizer, a Progress's chords for every Voice.

> **Note** A Track sees only the names published **above** it.

{{reference}}

The Publish module has no slots or controls of its own: each row you add is one.

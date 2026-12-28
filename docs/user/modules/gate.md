# Gate

Makes gates from a value: at a trigger (or when the value rises) a gate of a set length opens when the value passes the threshold. It turns a Turing lane, a Random or any controller into a rhythm.

## How to use it

Cable a value into `in` (a list too: each voice makes a gate of its own) and a beat into `trigger` (the `step` of a Turing, a divided clock). At each trigger the value is looked at: when it passes the **threshold**, a gate of **length** opens. Without a trigger a rise of the value makes a gate.

- **threshold** works the other way round from what you may expect: turned right, more values pass. With random values it is the chance of a gate: 0 never, 100 % always.
- **length** is in milliseconds, or, with the Clock's `bpm` cabled, in parts of a whole note (1/16, 1/4, …), so it follows the tempo.
- **long gates** (with a trigger): a trigger that comes while a gate is open starts a new note (*retrigger*), keeps the gate open for another length (*prolong*), or is left out (*ignore*): the gate ends at its own length.
- **mode** *heat*: the value is read as the Drums do: from 64 up a sure hit, below it a chance hit that the knob (now called heat) lets through. `pre` tells a Sequencer's step conditions what the chance decided.

`velocity` gives the value of each gate as a velocity, so a lane can be both the rhythm and the accent.

{{reference}}

## Reference notes
- **in**: the value that makes the gates; each voice makes a gate of its own.
- **trigger**: when the value is looked at. Not connected: a rise of the value makes a gate.
- **bpm**: the tempo of a Clock: the length counts in parts of a whole note.
- **lengths**: a length for each voice (connected by hand).
- **seed**: the number the chances of the mode heat come from (only in the mode heat). Not connected: free draws.
- **threshold**: a value makes a gate when value + threshold reach 100 %: 0 none, 100 % every value. In the mode heat it is the **heat**: how many of the chance hits play.
- **length**: how long a gate stays open: milliseconds, or with `bpm` 2048ths of a whole note (128 is 1/16, 512 is 1/4).
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **long gates**: *retrigger* (a trigger during a gate starts a new one), *prolong* (it keeps the gate open) or *ignore* (it is left out); only with a trigger cable.
- **mode**: *threshold* or *heat* (the value as the Drums read it: sure and chance hits).
- **gate**: high while a gate is open, one voice for each voice of `in`.
- **velocity**: the value at the moment each gate opened, held while it is open (in the mode heat scaled as the Drums do).
- **pre**: for each voice what the chance decided at its latest hit: 127 played, 0 dropped, 64 no decision. For a Sequencer's `pre` conditions, by a late cable.

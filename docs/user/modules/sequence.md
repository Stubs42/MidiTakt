# Sequence

Lanes of steps you edit by hand and keep in sixteen memory slots, **without a head of its own**: its lanes are **tapes** that **Heads** play. One Sequence can feed several Heads that each play it differently (another loop, backwards, every second step), on the same Track or on others.

It is a Turing without chance and without stepping: the lanes, the memory, the edit group, the groups and the lane files are the same, see [Lanes and steps](../lanes.html). Sequence lanes can have **step locks**: a master value that the unlocked steps play ([Step locks](../lanes/settings.html#step-locks-sequence-sequencer)).

## How to use it

Add a Sequence, then one or more **Heads** to its right; a Head finds the tapes on its left. Draw the lanes. Each Head has its loop, direction, stride and div. On the Sequence its lanes show a cursor for every Head that plays them, in the Head's colour.

`step` and `reset` move the head that **records**: with a beat on `step`, the record button of the edit group writes each lane's input at that head. Nothing else steps.

Switch slots in time as on the other lane modules ([Switching in time](../lanes/slots.html#switching-in-time)); patch `landed` into the Heads' `reset` so a *cue restart* starts them on their first step.

{{reference}}

## Reference notes
- **in step**: the beat that moves the recording head.
- **in reset**: the recording head goes back to the first step.
- **in mem**: the number of a memory slot (1 … 16): selects it; a change loads it as *slot change* says (the first number only selects it, so a loaded project keeps its tapes).
- **sync n**: a sync source for *cue at*.
- **in n**: a lane, and what it records.
- **length**: the length of the lanes set to *main*.
- **delay**: how long a step that records waits after its beat (0 … 100 ms).
- **master**: the master of a lane with step locks: what its unlocked steps play.
- **lanes in view**: how many lanes are shown at once.
- **show hidden lanes**: whether hidden lanes are shown.
- **slot change**: what a new number on `mem` does: none, recall, load (the default), cue restart or cue legato.
- **cue at**: where a cue lands: loop end, every *cue steps* steps, or a sync input.
- **cue steps**: the steps between cue points for *cue at* steps.
- **follow**: on, the editor is the tape that plays; off, you edit offline.
- **out step**: the `step` input, passed on.
- **out reset**: the `reset` input, passed on.
- **landed**: an event when a slot lands or on a reset: for the Heads' `reset`.
- **group n**: the tapes of the lanes of a group, one after the other.
- **out mem**: the number of the slot that plays.
- **tape n**: a lane's steps as far as its length goes, one list: what a Head plays.

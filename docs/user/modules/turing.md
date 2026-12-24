# Turing

A looper with the memory of a Turing machine, after OrangeLine's MORPHEUS: up to eight lanes of steps that play round and round, and change a little each time round. **lock** says how firmly the loops hold; **random** says whether a changed step gets a new random value or a value from the **source** (a memory slot, or what comes in). Lock it fully and it is a plain step sequencer; let go and it drifts.

Everything it shares with the other lane modules (drawing and the step menu, the lane menu, the memory slots, cueing, follow and freeze, groups, step conditions) is in the chapter [Lanes and steps](../lanes.html). This page is about what the Turing has on its own.

## How to use it

Its `step` finds a beat by itself (a published `Step`, or the `step` of a module on its left); else cable a Clock's `clock` and set **div** to 6 for sixteenths. Cable `cv 1`, `cv 2` … to the pitch, gate and velocity of a MIDI out, or `group 0` to a Drums' velocity.

**How it changes:** at each step, in a lane that is not locked, a step is replaced with the chance *1 − lock*:

- **lock** 100 %: nothing changes. 0 %: every step is replaced.
- **random** 100 %: a replacement is a new random value between the lane's low and high. 0 %: it comes from the **source**.
- **source** *memory*: the active memory slot at the same place, so the loop drifts towards the slot you recalled. *input*: what the lane's `in` slot carries now (an incoming sequence or a keyboard).

A lane's **lock button** (at its left) keeps chance away from that lane; L-click a step to lock just that step. The chance is free: no seed, never the same twice. What is kept is the loops and the memory.

**Recording:** with the input as source, **record** takes the inputs into the steps (see [The edit group](../lanes/editing.html#the-edit-group)). **delay** waits a few milliseconds after a step before it reads the input, for notes that arrive just after the beat.

**Steering the position:** a number on `pos` puts the heads on that step (the module then does not step by itself); with `set pos` too, a rise of `set pos` sends the heads there and the module steps on from it.

{{reference}}

## Reference notes
- **in step**: the beat; found by itself from a published `Step` or a module on the left.
- **in reset**: the heads go back to the first step.
- **pos**: a step number (0 the first): alone, the heads stand where it says and each new number is a step; with `set pos`, where a rise of `set pos` sends them.
- **set pos**: a rise sends the heads to `pos` (to the first step without a `pos` cable).
- **in mem**: the number of a memory slot (1 … 16): selects it; what a change does is set by *slot change*.
- **recall**: a rise recalls the selected slot (it becomes the source).
- **load**: a rise loads the selected slot into the lanes.
- **sync n**: a sync source for *cue at* (see [Switching in time](../lanes/slots.html#switching-in-time)).
- **in n**: the source of a lane: what it takes a replacement from with the source *input*, and what it records.
- **length**: the length of the lanes set to *main* (1 … 128 steps).
- **div**: the module steps on every *n*th event of `step`.
- **lock**: how firmly the loops hold: 100 % nothing changes, 0 % every step is replaced.
- **random**: where a replacement comes from: 100 % only chance, 0 % only the source.
- **delay**: how long a step that reads the input waits after its beat (0 … 100 ms).
- **source**: *memory* (the active slot) or *input* (the lanes' inputs).
- **momentary**: the **M** of the edit group: *click* acts on the whole loop, *momentary* only while held.
- **record**: *toggle*, *momentary* or *cycle* (one round of the loop).
- **lanes in view**: how many lanes are shown at once (all, or 1 … 8, the others scrolled to).
- **show hidden lanes**: whether hidden lanes are shown.
- **slot change**: what a new number on `mem` does: none, recall, load, cue restart or cue legato.
- **cue at**: where a cue lands: loop end, every *cue steps* steps, or a sync input.
- **cue steps**: the steps between cue points for *cue at* steps.
- **follow**: on, the editor is the tape that plays; off, the tape plays on by itself and you edit offline.
- **freeze**: on, the steps are ignored: the heads stand still and no step goes out.
- **out step**: an event at every step.
- **out reset**: the `reset` input, passed on.
- **landed**: an event when a slot lands or on a reset: patch it into the `reset` of Heads that play its tapes.
- **group n**: the lanes of a group, each at its voice (`group 0`: the lanes in no other group).
- **out mem**: the number of the slot that plays.
- **cv n**: the value of a lane's step now.
- **tape n**: a lane's whole loop as a list: what a Head plays.

# Sequencer

A Sequence and a Head in one module: up to sixteen lanes in sixteen memory slots, played forward by a head of its own. On top of that it has what a song needs: a **lead** and a **tail** for each lane (a pickup into a part and a fill out of it), **step conditions**, and slot switches that land on time.

Almost everything it does is described in the chapter [Lanes and steps](../lanes.html): drawing and the step menu, the lane menu, the memory slots with follow and write through, switching slots in time, the head with lead and tail, and step conditions. Driving several Sequencers from one song Sequencer is on [Songs](../lanes/songs.html).

## How to use it

1. Add a Clock and a Sequencer to a Track; cable the Sequencer's `step` to the Clock's `clock` and set **div** to 6 (sixteenths).
2. Set lane 1 to *pitch* (lane menu ▸ show as) and draw; draw high steps into lane 2.
3. Cable `value 1` to a MIDI out's `pitch` and `value 2` to its `gate`. Start the Clock.
4. Click slot 2, draw something else, and right-click it ▸ **cue restart**: it lands at the end of the loop.

It plays forward, one step at a time: lead and tail belong to a sequence played from start to end. To play its lanes another way, put a Head on its `tape n` outputs.

**The face:** **length**, **div** and **pre div** (the `step` events are divided by *pre div* before *div*: a song on the bar), **from**/**to** with **link**, **play** (loop or one-shot), **slot change**, **cue at**, **follow** and **freeze**. The field beside *cue at* shows the steps to the next cue point.

{{reference}}

## Reference notes
- **in step**: the beat: the head steps (and records, as a Sequence's).
- **in reset**: the head goes back to the start.
- **in mem**: the number of a slot (1 … 16); what a change does is set by *slot change*. With `next` patched it is the slot that plays now: a change lands at once.
- **load**: a rise switches to the slot `mem` names (or, without a `mem` cable, the slot selected on the page), as *slot change* says.
- **sync n**: a sync source for *cue at* (a bar, a phrase); every patched sync is measured all the time, so a lead knows when to start.
- **in left**: the countdown of a song Sequencer: a slot asked for on `next` lands when it runs out, its lead before it (see [Songs](../lanes/songs.html)).
- **next**: the slot that comes (a song's `next n`): it is armed and lands when `left` runs out, or at *cue at* without `left`.
- **pos**: a step number: as on the Head.
- **set pos**: a rise sends the head to `pos`.
- **fill**: a level for the step conditions: high, *fill* is on (see [Step conditions](../lanes/conditions.html)).
- **pre**: one value per voice for the *pre* conditions: high where that voice's latest random hit played (a Drums', Gate's or Cerberus' `pre`, by a late cable).
- **in n**: a lane, and what it records.
- **length**: the length of the lanes set to *main*.
- **delay**: how long a step that records waits after its beat (0 … 100 ms).
- **master**: the master of a lane with step locks.
- **pre div**: the `step` events are divided by this before *div* (16 on a sixteenth beat makes a step a bar).
- **div**: the head moves on every *n*th (pre-divided) event.
- **from**: the first step of the loop.
- **to**: the last step of the loop (*end*: the lane's length).
- **salt**: the number its random draws come from, for the chance conditions (see [The module menu](../working/module-menu.html)).
- **lanes in view**: how many lanes are shown at once.
- **show hidden lanes**: whether hidden lanes are shown.
- **play**: *loop* or *one-shot*.
- **link**: on, moving *from* or *to* moves the other by the same amount.
- **slot change**: what a click, a rise on `load` or a change on `mem` does: *ignore*, *play now* (legato, at once), *cue restart* (at the cue point, from the first step) or *cue legato* (at the cue point, keeping the head's place).
- **cue at**: where a cue lands: the loop end, every *cue steps* steps, or a rise on a sync input (not while `left` is patched).
- **cue steps**: the steps between cue points for *cue at* steps (1 … 128).
- **write through**: with follow on, each edit goes into the playing slot as well (module menu).
- **follow**: on, the editor shows the slot that plays and moves with it; off, you edit offline.
- **freeze**: on, the steps are ignored and the head holds.
- **out step**: an event at every advance.
- **loop**: an event at the start of every pass.
- **out reset**: the `reset` input, passed on.
- **landed**: an event when a slot lands (also the playing slot again) or on a reset.
- **group n**: the lanes of a group, each at its voice.
- **next n**: for each group, what its lanes give at the next step: a song tells its drums what comes.
- **out mem**: the slot that plays.
- **out left**: the `step` events until the head's next advance: a song tells its drums when.
- **value n**: each lane at the head, with lead and tail.
- **tape n**: each lane's loop as a list (a Head can play it).

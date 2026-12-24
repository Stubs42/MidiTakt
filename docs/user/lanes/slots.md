# Memory slots

A Turing, a Sequence and a Sequencer each keep **16 memory slots**, the numbered grid at its right (a Head has none: it plays the lanes of a Sequence). A slot holds all lanes' steps, their locks and the loop settings. The slot that plays is **red**.

## Three places

- **The slots**: what you stored.
- **The tape**: what the head plays, a copy of a slot taken when it lands.
- **The edit buffer**: what the lanes show and you edit.

Whether you hear your edits at once depends on **follow**:

- **follow on**: the lanes show the tape that plays. An edit is heard at once. It is temporary (drawn **red**) and is gone when another slot lands, unless you **store** it. With **write through** on (Sequencer, module menu) each edit goes into the playing slot as well; the steps are drawn **green**.
- **follow off**: you edit offline. The tape plays on as it is; your edits stay in the buffer, red where they differ from the slot they came from, until you store them into a slot (a Sequencer: or revert them).

## The memory buttons

On a **Turing** or a **Sequence**, a **click** on a slot **selects** it, and the buttons act on the selected slot:

- **recall** (Turing): the lanes morph toward the slot as their chance lets them; nothing is copied.
- **load**: the slot into the tape of all lanes at once (follow off: into the editor only, what plays goes on).
- **store**: the tapes of all lanes into the slot.

On a **Sequencer** the slot you edit is the slot that plays:

- **store**: the edit buffer into its slot. **revert** drops the edits.
- A **click** on a slot: with follow on, it plays the slot as **slot change** says, and follow turns off; with follow off, it only shows the slot in the editor. With edits not stored, you are asked first: **store**, **discard** or **cancel**.

On all three, **Shift + click** on a slot cues it (restart).

## The slot menu

Right-click a slot:

- **play now**: at once; the head plays on where it is.
- **cue legato**: at the cue point; the head plays on where it is.
- **cue restart**: at the cue point; the slot starts on its first step (a Sequencer plays the tail of the slot it leaves).
- **store here** (Sequencer): the edit buffer into this slot.
- **copy slot**, **paste slot**, **clear slot**: a slot as a whole, also into another module of the same kind (a Sequencer's slot into a Turing leaves out its lead, tail and loop settings). A cleared slot is as nobody stored into it.
- **export sequence**, **import sequence**.

## Switching in time

- **slot change**: what a click and a rise on `load` or a change on `mem` do: *ignore* / *none*, *recall* (Turing), *load* / *play now*, *cue restart*, *cue legato*.
- **cue at**: where a cue lands. *loop end*; *steps*: every **cue steps** steps (1 … 128); or a rise on **sync 1** … **sync 4**, inputs you patch with a bar, a phrase or a song track.
- A slot that waits **blinks** and counts down the steps to its cue point.
- **landed**: an event when a slot lands or on a reset. On a Sequence, cable it into the `reset` of its Heads, so a cue restart starts them on their first step.
- The **mem** input picks a slot by number, and the **mem** output gives the slot that plays: a song Sequencer can switch the slots of other modules step by step.

> **Note** Follow and freeze are not kept with a slot; slot change, cue at and cue steps neither.

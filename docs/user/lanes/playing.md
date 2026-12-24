# Playing

## The head

A Sequencer and a Head have a **head** that moves over the steps; a Turing's lanes move by themselves. Each event on `step` is counted, and every **div** events the head advances one step (`div` 6 on the Clock's 24 ticks to a quarter: sixteenths). With a div above 1 a thin line runs through the step, showing how far it has come.

- **from**, **to**: the loop. Drag a loop marker's triangle in the lane to move it; the head follows at its next step.
- **reset** puts the head on its first step; **pos** and **set pos** put it on a step from a cable.
- A Head also has a **direction** and a **stride**, so one tape can be read in many ways.

## Freeze and goto

- **freeze**: the step events neither move the head nor count. No pass ends while frozen, so a slot waiting for the loop end waits too. `reset` and `set pos` still act.
- **goto now** (step menu): the head goes to this step at its next step. **goto cue**: at the cue point.
- **goto lands** (Head, its menu): on the *next step*, or at the *loop end*.

## Lead and tail

A Sequencer lane can have a **lead** and a **tail**: up to a few steps (lane menu › **lead**, **tail**) drawn before and after the loop.

- The **lead** plays before the loop when its slot is entered: a pickup into the new part.
- The **tail** plays after the loop when its slot is left: a fill out of the old part.
- **take lead** and **take tail** say whether this slot's lead and tail play at all.

A slot cued before the cue point plays its lead over the last steps before it. A cue legato plays the lead only on the lanes it lands on their first step, and no tail.

## What comes next (Sequencer)

- **next 0**, **next n**: what each lane gives at its next step, beside `group 0` and each group.
- **left**: the step events until the head's next advance.

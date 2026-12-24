# Head

A play head for tapes: it plays the `tape` outputs of a Turing or a Sequence with a loop, a direction and a stride of its own. Several Heads on one tape play it in several ways at once: one forward, one backward at half speed, one at random over the first four steps.

What a Head shares with the other lane modules (the lane menu, freeze and goto, step conditions) is in [Lanes and steps](../lanes.html); the head itself is described in [Playing](../lanes/playing.html).

## How to use it

Put it to the right of a Turing or a Sequence and cable the tapes into `tape 1`, `tape 2` (the + slot adds lanes; connected by hand). The first lane is the master: its length is the end of the tape. The display shows the tapes with the loop markers and the head. Take `value 1`, `value 2` … to a MIDI out. Its `step` finds a beat by itself.

- **from** / **to**: the loop range on the tape (*end*: the end of the first lane's tape). Drag the markers in the display. **link** (the square between the knobs): the two move together, so the loop slides over the tape.
- **direction**: *forward*, *backward*, *bounce* (with **bounce ends**: which ends are played twice) or *random* (with **seed**: *random* draws freely, any other number repeats the same order every pass; `weights` makes some steps likelier).
- **stride**: how many steps one advance moves (1 … 16).
- **div**: the head moves on every *n*th beat.
- **play**: *loop*, or *one-shot* (one pass, then it holds its last step until a reset).
- **mode** *goto*: a click on a step sends the head there (**goto lands** in the menu: at the next step or at the loop end). **freeze**: the steps are ignored, the head holds.

Patch the Sequence's `landed` into `reset` so a slot that lands starts the Head on its first step.

{{reference}}

## Reference notes
- **in step**: the beat; found by itself from a published `Step` or a module on the left.
- **in reset**: a rise sends the head to the start of its loop.
- **pos**: a step number (0 is *from*): alone, the head stands where it says and each new number is a step; with `set pos`, where a rise of `set pos` sends it.
- **set pos**: a rise sends the head to `pos` (to *from* without a `pos` cable).
- **weights**: a list (a lane's tape): how likely each step is for the direction *random*; a step with 0 is never drawn. Not connected: all equal.
- **tape n**: the tape of a lane (a Turing's or Sequence's `tape n`, or a published name).
- **div**: the head moves on every *n*th event of `step` (1 … 128).
- **from**: the first step of the loop.
- **to**: the last step of the loop (*end*: the end of the first lane's tape; past it the tape repeats).
- **stride**: the steps one advance moves (not for *random*).
- **seed**: for *random*: *random* draws freely, any other number gives the same order in every pass. A cable carries the number itself.
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **direction**: forward, backward, bounce or random.
- **play**: *loop* or *one-shot*.
- **bounce ends**: for *bounce*: the ends played once, the first twice, the last twice, or both twice.
- **link**: on, moving *from* or *to* moves the other by the same amount.
- **lanes in view**: how many lanes are shown at once.
- **show hidden lanes**: whether hidden lanes are shown.
- **goto lands**: where a goto lands: at the *next step* or at the *loop end*.
- **freeze**: on, the steps are ignored and the head holds.
- **mode**: *edit* (a click on a step does nothing to the head) or *goto* (the head goes there).
- **out step**: an event at every advance.
- **loop**: an event at the start of every pass (and at a reset).
- **out reset**: the `reset` input, passed on.
- **value n**: the value of lane *n*'s tape at the head.

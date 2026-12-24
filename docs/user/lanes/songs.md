# Songs (Sequencer)

One Sequencer can play the slots of others: a **song** Sequencer whose lanes are slot numbers, and **part** Sequencers (drums, bass, chords) that switch to the slot the song says. Because the song tells its parts *what* comes and *when*, each part plays the **lead** of the slot that comes before the switch and the **tail** of the old one after it, exactly on time.

## The song patch

1. A **song** Sequencer on the same clock as its parts, with **pre div** set so that one of its steps is a bar (16 on a sixteenth beat), and **div** the bars of a song step. One lane per part, its steps the slot numbers (lane menu: low 1, high 16).
2. Publish the song's `next 0` (what every song lane gives at its next step) and its `left`.
3. On each part: an **Index** picks that part's song lane out of the published `next 0` (index = the lane's voice) into the part's `next`; the published `left` goes into the part's `left`. Set the part's **slot change** to *cue restart* or *cue legato*.

(A song lane in a group of its own has its own `next n` too, which can go straight into a part's `next`.)

At the start of each song step `next` already shows the slot after it and `left` the whole count to the next song step. The part arms that slot, plays its lead over the last steps and switches exactly when the song steps. A `next` that names the slot that plays switches nothing: the pattern runs on.

The part's `mem` input stays "the slot that plays now": a change there lands at once (a start, a goto).

## Without a song

Switching by hand waits for **cue at** (the loop end, every *cue steps* steps, or a sync input you patch with a bar or a phrase); see [Switching in time](slots.html#switching-in-time). The lead plays before the cue point there too. While a switch waits, the target slot's button counts down the steps (−7, −6, …); a sync not seen twice yet shows `?` and no lead plays.

## Rules

- A lane plays the lead only when the switch lands it on its first step: a legato switch that keeps a lane elsewhere plays no lead there, and no tail.
- A menu action (play now, cue legato, cue restart) uses *cue at*, never `left`.
- A new slot asked for while a switch is armed: the latest wins.
- The lead plays only while the head plays the whole range (no lead on a lane loop or a from/to range).

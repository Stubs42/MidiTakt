# A drum groove

A Turing plays the drums: one lane for each sound, high steps sure hits, half-high steps chance hits. A **Drums** module turns the lanes into the notes of your drum machine, and a **Ratchet** adds rolls.

## The patch

1. **The beat.** Click the **+** of the Track and add a **Publish**. Publish the Clock's `clock` and `bpm`, so every Track below finds them.
2. **The lanes.** Add a **Turing**, cable its `step` to the Clock's `clock` and set **div** to 6 (sixteenths). Use one lane for each sound: lanes 1 to 4 for kick, snare, closed hat and open hat. In each lane's menu set **show as** to *drum velocity*.
3. **Draw** the pattern: kick on 1, 5, 9, 13 all the way up; snare on 5 and 13; hats on every other step, half high.
4. **The kit.** Add a **Drums**. Cable `Turing.step → Drums.step` and `Turing.group 0 → Drums.velocity`: lane 1 is channel 1, lane 2 channel 2, and so on. On its **map** page set each channel's *pitch out* to the note of that sound on your drum machine (36 kick, 38 snare, 42 and 46 hats on most).
5. **The out.** Add a **MIDI out** on the drum machine's channel. Its `gate`, `pitch` and `velocity` take the Drums' by themselves. Start the Clock.

From 64 up a step always plays; below 64 it is a chance hit. Turn the Drums' **heat** to hear more or fewer of them. On the **heat attenuation** page you can keep the kick steady while the hats follow the heat.

## Rolls and feel

- Put a **Ratchet** between the Drums and the MIDI out and turn **ratchets** up a little: every hit becomes a roll. Cable a fifth Turing lane into its `counts` to roll only on some steps.
- Put a **Humanizer** before the MIDI out: **timing** lets hits come a little late, **velocity** varies how hard.
- Lower the Turing's **lock** on the hat lane only (its lock button keeps the other lanes still): the hats change while kick and snare stay.

## Further

- Store a few patterns in the Turing's memory slots and switch them with **cue restart** on the bar (see [Switching in time](../lanes/slots.html#switching-in-time)).
- A Sequencer instead of the Turing gives each lane a lead and a tail: a fill before the next part.

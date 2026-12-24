# Drums

Drum channels: sixteen channels, each with its note, a gate length, a velocity curve and a heat. Low velocities are **chance hits** that the **heat** knob lets through, so one knob turns a sparse beat into a busy one.

## How to use it

There are two ways to feed it:

- **Notes**: put it after a MIDI in, a Turing or a Sequencer; `gate`, `pitch` and `velocity` find their cables. A note whose pitch is a channel's *pitch in* is a hit of that channel and goes out as its *pitch out*. A pitch that is in no channel passes unchanged.
- **Lanes**: cable the `step` of a Turing (or a Head) into `step` and its `group 0` (or another group) into `velocity`: lane 1 is channel 1, lane 2 channel 2, … At every step every lane with a velocity above 0 is a hit.

**The velocity is the rule:** from 64 up a hit always plays (64 … 127 become the velocities 1 … 127); from 1 to 63 it is a chance hit (1 … 63 become 1 … 127), which plays as often as the heat says. 0 is no hit. So a lane drawn half high plays its notes by chance, a lane drawn high plays them always.

**The pages** of the display (click the page names): **map** (the note in and out of each channel), **gate length** (0: the gate as it comes in; else in 32nd notes, which needs the Clock's `bpm`), **velocity curve** (bend each channel's velocities up or down) and **heat attenuation** (how much of the heat knob a channel takes: 100 % all of it, 0 mutes its chance hits, below 0 turns it round).

`pre` tells a Sequencer's step conditions what the chance decided at each step.

{{reference}}

## Reference notes
- **in gate**: the hits (with notes; not read while `step` is connected).
- **in pitch**: the notes; a pitch is a channel by its *pitch in*. With `step` and no pitch cable the voice is the channel.
- **in velocity**: the velocities: the rule of sure and chance hits (see above). With `step`: one voice for each channel.
- **seed**: the number the chances come from: the same seed and pitch give the same draw. Not connected: free draws.
- **step**: the steps of a Turing or a Head: at each one every voice with a velocity above 0 is a hit.
- **bpm**: the tempo of a Clock, for gate lengths in 32nd notes. Not connected: 120 bpm.
- **heat**: how many of the chance hits play (0 none, 100 % all).
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **page**: the page the display shows: map, gate length, velocity curve or heat attenuation.
- **out gate**: the hits that play.
- **out pitch**: the note of each hit, its channel's *pitch out*.
- **out velocity**: the velocity of each hit, through its channel's curve.
- **pre**: for each voice what the chance decided at its latest step: 127 played, 0 dropped by the heat, 64 no decision (a sure hit, or no hit). For a Sequencer's `pre` conditions, by a late cable.

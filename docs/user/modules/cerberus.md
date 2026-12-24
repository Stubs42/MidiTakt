# Cerberus

Thins out a busy line of gates. A gate has to pass three heads, each one only while it is on: its **pitch** must be in a pool, a **value** must reach a threshold, and a **chance** (the heat) must let it through. The pitch is never changed; only some gates do not go out.

## How to use it

Put it between a gate source (a Turing, a Sequencer) and the MIDI out; `gate` and `pitch` find their cables by themselves.

1. **pool**: cable notes into `pool` (a Scale, a held chord). With the pool button lit, only gates whose pitch is one of the pool's (octave included) pass.
2. **threshold**: cable a value into `value`. A gate passes when the value plus the threshold knob reach 100 %: a low value needs a high knob. 100 % lets everything through.
3. **heat**: the chance that a gate passes, the knob times the `heat` input. A seed on `seed` makes the same gates pass every time round.

The decision is made when a gate rises and is kept until it falls. `pre` tells a Sequencer's step conditions what the heat decided, as the Drums' does.

{{reference}}

## Reference notes
- **in gate**: the gates to thin out.
- **in pitch**: the pitches of the voices; needed for the pool.
- **pool**: the notes that may pass (exactly, octave included).
- **toggle**: an event (or a click on the pool button) switches the pool filter on and off.
- **value**: the value of the threshold head. Not connected: the head is off (or, with *value from gate*, the level of the gate).
- **in heat**: a share that multiplies the heat knob. Not connected: 100 % (or, with *heat from gate*, the level of the gate).
- **seed**: the number the chances come from at each gate (a Random that gives a new one every step: the same line every time). Not connected: free draws.
- **threshold**: what the value needs to pass: value + threshold ≥ 100 %. 100 % lets every gate pass, 0 % none.
- **heat**: the chance that a gate passes (0 … 100 %).
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **pool at start**: whether the pool filter is on when the project starts.
- **value from gate**: on, the level of the gate is the value while `value` is not connected (a gate line that carries velocities thins itself by them).
- **heat from gate**: on, the level of the gate is the heat share while `heat` is not connected.
- **out gate**: the gates that passed.
- **pre**: for each voice what the heat decided at its latest gate: 127 passed, 0 swallowed, 64 no decision (the heat was off, or another head swallowed it). For a Sequencer's `pre` conditions, by a late cable.

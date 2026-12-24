# Random

A random value that changes every **cycle** steps, between **low** and **high**, and starts its loop again after **length** steps. With a **seed** the loop is the same every time it comes round: random, but a pattern you can keep.

## How to use it

Cable a beat into `step` (a 1/16 clock or the `step` of a Turing finds itself; a Clock's `clock` through a Div). Take `value` to a knob, a Quantizer's `seed`, a Gate's `in`. The scope above the knobs shows the values it made.

- **cycle**: how many steps one value lasts (16: a new value every bar of sixteenths).
- **length**: after this many steps it starts its loop again (∞: never). With a seed other than *random*, the loop then plays the same values again.
- **seed**: *random* (0) draws new values all the time; any other number gives a loop of its own. A cable into the seed (another Random's value) gives a new loop each time that value changes: Randoms inside Randoms make songs of loops.
- **low** / **high**: the range of the values.

It counts where it is: `count` (which cycle of the loop plays), `cycles` (how many a loop has) and `progress` (how far into the cycle), for a **Count** module or for arithmetic. `cycle` and `loop` are events at each new value and each new loop. `step` and `reset` pass the beat on to the next module.

{{reference}}

## Reference notes
- **in step**: the events that count it; each is one step of the cycle and the length.
- **in reset**: a rise starts it from the beginning: the next step is step 0 of the loop.
- **seed**: the number the loop comes from: *random* (0) never repeats, any other number repeats its loop. A cable carries the number itself; the seed is read at the start of each loop.
- **cycle**: how many steps one value lasts (a cable adds its number).
- **length**: after how many steps the loop starts again (∞: never; a cable adds its number).
- **low**: the lowest value it makes.
- **high**: the highest value it makes.
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **value**: the random value, between low and high; new at the start of every cycle.
- **out cycle**: an event at the start of every cycle (a new value, even when it happens to be the same).
- **loop**: an event at the start of every loop (after a start or a reset, and each time the length runs out).
- **out step**: the `step` input, passed on.
- **out reset**: the `reset` input, passed on.
- **count**: which cycle of the loop plays, from 1.
- **cycles**: how many cycles begin in a loop (0 for ∞).
- **progress**: how far it is into its cycle: 0 at its start, rising towards the top by its end.

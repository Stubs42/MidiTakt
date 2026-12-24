# S&H

Sample and hold: takes the value of its input and holds it. In **sample & hold** it takes the value when its trigger rises; in **track & hold** it follows the input while the trigger is high and holds the last value while it is low.

## How to use it

Cable a value into `in` (a list too: every voice is held) and a trigger into `trigger`: the `step` of a Turing, a gate, a key. Both are connected by hand. Click the button for the mode. Without a trigger the output follows the input.

What it holds is saved with the project: after a reload it is still there, and it goes out again, so a controller that shows the value (a motor fader, an LED ring) is set back to it.

{{reference}}

## Reference notes
- **in in**: the value to take, or a list of them.
- **trigger**: when to take it: its rise (sample & hold), or while it is high (track & hold). Not connected: the output follows the input.
- **mode**: *sample & hold* or *track & hold*.
- **out out**: the value held.

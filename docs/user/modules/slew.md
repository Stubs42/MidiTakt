# Slew

Makes a value follow its input no faster than set. For glides and for smooth moves of a controller that jumps.

## How to use it

Cable a value into `in` (a list too: each voice slews by itself) and take `out` on. Pick the **mode** with the button:

- **time**: every change takes this long, however far it goes.
- **rate**: the value moves at most so many steps a second; a far jump takes longer than a near one.

With a Clock's `clock` on `clock` the time is in parts of a whole note (and the rate per quarter note), so it follows the tempo. 0 is no slew.

{{reference}}

## Reference notes
- **in in**: the value, or a list of them.
- **clock**: the ticks of a Clock: the time follows the tempo. Not connected: milliseconds.
- **time**: *time* mode: how long a change takes (0 … 1024 ms, or 1024ths of a whole note with a clock). *rate* mode: how many 7 bit steps a second (or a quarter note) it may move.
- **mode**: *time* or *rate*.
- **out out**: the slewed value.

# Curve

Bends a value along a curve: straight at 50 %, sagging below it, bulging above it. For velocity curves and for the response of a controller.

## How to use it

Cable a value into `in` (a list too: every voice goes through the curve by itself) and turn **curve**. The box above the knob shows the curve. At 0 % the curve lies flat along the bottom (nothing comes out), at 100 % flat along the top. Rename the slots to `velocity` to bend the velocity of a Track on its way to the MIDI out.

{{reference}}

## Reference notes
- **in in**: the value, or a list of them.
- **curve**: the bend: 50 % straight, below it low values stay low longer, above it they rise fast.
- **out out**: the bent value.

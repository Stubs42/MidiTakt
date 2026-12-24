# Attenuator

Scales a value and moves it: makes a controller swing less (or more, or upside down) and lifts or lowers it. Its slots can be renamed, so it can sit in a bus such as `velocity` and change it on the way.

## How to use it

Cable a value into `in` and take `out` on. **scale** multiplies (100 % leaves it, 50 % halves it, −100 % turns it upside down); **offset** adds to it. The three buttons under the knobs:

- **output**: whether the result is a 7 bit (0 … 127) or a 14 bit (0 … 16383) value.
- **mode**: *unipolar* scales the value itself, 0 stays 0; *bipolar* scales its distance from the middle, so the middle stays and −100 % mirrors the value around it (for an LFO that swings around the centre).
- **order**: the scale first and then the offset, or the other way round.

To sit in a bus, rename `in` and `out` (for example to `velocity`) and set the input to auto.

{{reference}}

## Reference notes
- **in in**: the value to change, 7 or 14 bit (it is taken as a share of its own range).
- **in offset**: a cable for the offset knob.
- **in scale**: a cable for the scale knob.
- **offset**: what is added, in the units of the output (± 127 at 7 bit, ± 16383 at 14 bit).
- **scale**: the factor, −200 … +200 %.
- **order**: *scale > offset* or *offset > scale*: which comes first.
- **mode**: *unipolar* (0 stays 0) or *bipolar* (the middle stays).
- **output**: 7 bit or 14 bit.
- **out out**: the changed value.

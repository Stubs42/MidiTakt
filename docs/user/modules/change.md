# Change

Holds the last value that came in, and gives a pulse whenever a new value differs from it. To start something when a controller moves, or to keep a value when its source goes quiet.

## How to use it

Cable a value into `in` (a list too). `out` is the last value; `change` is an event whenever a different value comes in. Rename the slots, for example both to `velocity` with the input on auto, and the module holds the velocity of the left for everything on its right.

{{reference}}

## Reference notes
- **in in**: the value, or a list of them. Nothing on the cable: what is held stays.
- **out out**: the last value that came in, held until another one comes.
- **change**: an event when a value comes in that differs from the one held.

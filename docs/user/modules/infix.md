# Infix

The counterpart of **Index**: puts a value at one voice of a list. Chain several to build a list voice by voice.

## How to use it

Cable the list into `in` and the value into `value`; set **index** (counted from 0). The value replaces that voice. When the list is shorter (or there is none), the voices up to the index are filled with **fill**.

An example: a Gate's `pre` should reach the voice of the condition lane that reads it. One Infix with that index and a fill of 64 (no decision) does it.

{{reference}}

## Reference notes
- **in in**: the list. Not connected: a list made of `fill` up to the index.
- **value**: the value to put in (the first one of a list). Not connected: the list passes unchanged.
- **index**: which voice gets the value, from 0. A cable carries the number itself.
- **fill**: the value of the voices that are added to reach the index (0 … 127).
- **out out**: the list with the voice changed.

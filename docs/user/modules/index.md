# Index

Picks the voice at one index out of a list, for each of several lists. For example one channel's values out of the lists of a Mix, or one lane's value out of a Turing's `values`.

## How to use it

Cable a list into `in 1` and set **index** (counted from 0); `out 1` gives that one voice. Add channels with the + slot: every channel gives the voice at the same index out of its own list. The index knob takes a cable, whose number is the index.

{{reference}}

## Reference notes
- **in n**: a list (`in 1` … `in 8`).
- **index**: which voice, from 0 (up to 63). An index past the end of a list gives 0.
- **out n**: the voice at the index of the channel's list.

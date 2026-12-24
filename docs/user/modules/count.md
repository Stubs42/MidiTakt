# Count

Shows where counts are: a row for each count, as *5 / 16* and a row of boxes, and a pulse when a count begins again. Made for the `count`, `cycles` and `progress` of a Random, but any numbers work.

## How to use it

Cable a Random's `count` into `count 1`, its `cycles` into `cycles 1` and its `progress` into `progress 1`: the row shows which cycle of the loop plays, and the lit box fills up as the cycle goes on. The + slot adds a row (up to six). `start n` is an event when its count becomes 1, at the start of each loop. Type a row's name into its name cell; its colour is in the row's menu (right mouse button). It counts nothing itself.

{{reference}}

## Reference notes
- **count n**: the number that is shown (which cycle plays), from 1.
- **cycles n**: how many there are; the row has that many boxes.
- **progress n**: how far the count is on its way to the next (0 … the top): the lit box fills up.
- **start n**: an event when its count becomes 1.

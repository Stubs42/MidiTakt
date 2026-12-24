# Step conditions

A Sequencer lane whose **show as** is *condition* is a lane of **conditions**: each step says whether that step plays. The lane puts out a gate, high where the condition is true (or the step has none), low where it is false. Combine it with a gate lane in a **Logic** module (AND), or with velocities in a **Math** module (min), and only the steps whose condition is true play.

## The conditions

Click a condition step to choose:

| Condition | Plays |
|---|---|
| *none* | always |
| step select, e.g. `1:4`, `1,5,6:8` | on the passes listed, out of every so many passes |
| `fill` / `!fill` | while fill is on / off |
| `pre` / `!pre` | when the lane's latest decision played / did not |
| `first` / `!first` | only on the lane's first pass (after the slot landed, a start or a reset) / on every other |

A double click sets *none*. On a step select, a click toggles the pass under the pointer; the step menu has **condition length** and **pass n**.

## pre: after a random hit

Each condition lane keeps a **pre** flag. A step that decides (a step select, `fill`, `first`) sets it to its result. The lane's `pre` input brings in random decisions from elsewhere: **Drums**, **Gate** and **Cerberus** have a `pre` output, per voice 127 when a chance hit played, 0 when it was dropped, 64 when there was no decision. Cable it (published *late*) into the Sequencer's `pre` and a `pre` step plays only after a hit that played.

## Groups

A group whose lanes are all condition lanes puts out **high** at the voices that have no lane: no condition means the step plays.

> **Note** Condition lanes take no step locks, recording or randomize. **clear** sets their steps to *none*.

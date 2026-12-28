# The lane menu

Right-click a lane's name (the number at its left) or any part of the lane that is not a step. The lane menu holds the lane's settings, then what acts on the whole lane.

## Length and loop

- **length**: the lane's own number of steps, or *main* to follow the module's `length`. Lanes of different lengths run against each other.
- **length mode** (a lane of its own length): *fixed* keeps the number of steps when you insert or delete; *dynamic* lets the lane grow and shrink. Main lanes take the module's **length** button instead.
- **loop** (Sequencer): *main* starts the lane again with the module's loop; *lane* gives it a loop of its own, so lanes of 16, 5 and 7 steps run against each other. **loop steps** sets that loop: empty for the whole lane, one number for a step to the end, two for a start and an end.
- **lead**, **tail**, **take lead**, **take tail** (Sequencer): see [Playing](playing.md#lead-and-tail).

## Values

- **range**: the lowest and highest value of the lane, in its format (note names such as `C3 C5` in a pitch lane). Drawing, randomize and the outputs stay inside it.
- **display range**: two numbers to show instead of the raw values (empty: the lane's format).
- **defaults**: the values a double click and *reset to default* use.
- **snap**: the lane shows and puts out whole values in its format (semitones in a pitch lane). Switching to pitch turns it on.
- **gated**: a step with a high value pulls the output low for a moment before it, so every such step is a new gate. Use it on a gate lane: the same pitch twice is then two notes.

### Step locks (Sequence, Sequencer)

**enable step locks** turns the lane into a line of parameter locks. The lane gets a **master**, a cell at the right of its `edit` button: every step that is not locked plays the master, a locked step plays its own value. The master is a knob: drag it, or cable it. On a `drum hits` lane the master is edited like a step: its hit button gives a hit and switches it between fixed and random, a double click on it takes the hit away, and a drag above it sets the velocity. Switching locks on starts the master at the average of the lane's steps, so nothing jumps. **auto lock** locks a step when you draw it; **clear all locks** unlocks every step.

## How the lane looks

- **show as**: what the values are.
  - *14 bit*, *7 bit*: plain values (0 … 16383, 0 … 127).
  - *pitch*: note names.
  - *drum velocity*, *drum hits*: hits of a drum voice, with a velocity bar.
  - *condition* (Sequencer): [step conditions](conditions.md).
- **show values**: the numbers on the steps.
- **step display**: a long step *repeated* in each column it fills, or *stretched* over them.
- **draw as**: *bars* or *a stepped line*; **bars from** *the bottom* or *the middle*; **scale the bars to the range**.
- **x-grid**, **y-grid**: lines every so many steps and values. **column lock**: a drag stays in the column it started in.
- **name**: the lane's name; its outputs and its input are called after it.
- **voice n**: which voice of the module's groups the lane is. **colour**, **the colour of the module**.
- **lanes in view**, **hide this lane**, **show hidden lanes**: how many lanes the module shows, and which.

## Files

- **export lane…**, **import lane…**: the whole lane with its settings, steps and memory slots.
- **export sequence…**, **import sequence…**: the steps alone.
- **duplicate lane**: a lane at the end with this lane's settings, steps and memory.
- **remove this lane**.

The module menu has **copy lanes** and **paste lanes**: all lanes, with their settings, steps, memory slots and groups, into another lane module (a Turing into a Sequencer, say).

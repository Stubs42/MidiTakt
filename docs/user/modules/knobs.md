# Knobs

Knobs of your own, each a value output. Cable them to CC rows of a MIDI out to send controllers, or to the knobs of other modules to steer several things from one place. A knob can be a field or a button too.

## How to use it

A new module has one knob; **add a knob** in the module menu adds more (a column for every three). The menu of a knob sets it up:

- **name** and **unit**: what it shows.
- **range**: the lowest and highest value it gives.
- **14 bit**: off it gives 0 … 127, on 0 … 16383.
- **display**: drawn as a *knob*, a *field*, or a button that *clicks*, is *pushed* (high while held) or *toggles*. A button can have a **key** of the computer keyboard.
- **remove this knob**.

A knob can be connected itself (a Turing lane, a Random, a controller): the cable moves it as it moves any knob, and the output is what it comes to.

{{reference}}

## Reference notes
- **knob n**: a knob (`knob 1` …); its range, name and look are in its menu. Its output gives its value.

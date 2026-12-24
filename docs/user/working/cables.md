# Slots and cables

## Auto

Most input slots start on **auto**: they take the nearest output **of the same name** at their left in the Track. A `pitch` slot finds the pitch of the module before it, a `gate` its gate. That is why a row of modules often plays without a single cable drawn.

A few slots start **unconnected** on purpose (a clock input, a seed): connect those by hand.

## A cable by hand

- **Click** an input slot: connect mode starts and the outputs you can pick light up. Click one. **Esc** ends connect mode without a cable.
- Or **right-click** the slot (or a knob) and use **connect to ▸**: every output that fits, by module, and the names the Tracks above publish under **Published**.
- **Double-click** a slot to put it back on auto.

A connected slot takes the colour of its source. **Hover** it to see where it comes from and the values of its voices; **watch values** in its menu keeps that window open.

## Buses

When a module has an input and an output of the same name, it passes that name on: a Quantizer takes `pitch` and gives `pitch`. The name flows along the Track like a bus, each module changing it on the way, and the next one on auto takes the changed one.

## Across Tracks

A **Publish** module gives outputs of its Track a name. Every Track **below** it can use the name: auto finds it as it finds one at its left, and **connect to ▸ Published** lists it. A Clock's tempo and a step are often published once, at the top, and used everywhere.

> **Note** A Track sees only what the Tracks **above** it publish: {{name}} works from the top down. Move a Track (Shift + drag) to change that.

## Output slots

The outputs show when you connect. To see them always, switch on **show output slots** in the module menu: they stand at the module's right, and each has a menu of its own (right-click), with **Help**.

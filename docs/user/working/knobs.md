# Knobs, buttons and fields

## Knobs

- **Drag** a knob on its dial: up and down, or around it (the header's **Knobs** button switches). **Shift** while dragging turns it finely. With a mouse, up and down is the easier one; with a finger, around it (*rotary*) feels more natural.
- **Double-click** it: back to its default.
- **Right-click** it for its menu: the fields **value** and **range** at the top (a range of its own, for a knob you mostly need in its low values), **reset to default**, **set default**, connecting, and its cable mode.

## A cable on a knob

Almost every knob takes a cable (**connect to ▸** in its menu). What the cable does is the knob's **cable mode**, in its menu once a cable is on it:

- **offset**: the cable is added to the knob (the start).
- **attenuate**: the knob is how much of the cable gets through.
- **relative**, **center**: the cable moves the value around the knob's position.
- **locked**: the cable alone sets the value; the knob cannot be dragged.

Hold **S** and drag a connected knob to set how strongly the cable acts (its scale); a small dial inside the knob shows it.

A cable can push a value past the knob's range: the knob then draws its value in **red** at the end it went past, and its number shows the real value.

A knob takes one value from its cable: the first voice. A cable that carries several voices (a Sequencer's group, a Gate's gates) moves the knob only by what is on voice 1; a gate on voice 14 does not reach it. To drive a knob from a lane, give that lane voice 1. The connectable buttons below read voice 1 the same way.

## Buttons

Some buttons take a cable too: those that change what a module plays (a Clock's run, an Arp's order). A button with two options switches on above 0; one with more options takes the cable's value as the option (0, 1, 2 …, counted in 7 bit: 1 is 128 on the 14-bit scale; a value above the last option picks the last one). Each module's reference lists which value picks which option. In **offset** (a new cable starts in it) the cable counts on from the button's own option and comes round after the last: with *prolong* set, a value of 1 picks the option after it; a two-option button turns the other way while the cable is above 0. In **locked** the cable alone picks, and a click does nothing.

## Fields

A number field works like a knob: drag it up and down, or click it and type, then **Enter**. Names are typed straight into the fields of a menu.

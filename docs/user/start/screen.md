# The screen

MidiTakt has two parts: the **header** at the top and the **rack** below it, a stack of Tracks.

![The screen with the first patch: the header, and a Track with a Clock, a Turing and a MIDI out](../pictures/screen-first-patch.png)

## The header

From left to right:

- **Panic** (Ctrl+.): all notes off on every MIDI out. For a note that hangs.
- **Project ▾** and the project's name: new, open, save, save as, and the menu of the whole project. Click the name to rename the project.
- **Undo**, **Redo** (Ctrl+Z, Ctrl+Shift+Z). **Snapshot** keeps the project as it is now; **Recall** goes back to it, and an undo after that returns to where you were.
- The **tempo** of the first Clock module: green with ▶ while it runs, red with ■ while it stands. *no clock* means its device sends no clock. Without a Clock module nothing shows.
- **engine**: how busy the engine is, the longest piece of work of the last second (*peak*) and how much later than planned it ran (*late*). It turns orange, then red, when MIDI may come late. Point at it for more; click it to start the worst values over.
- **Restart server** (with `ENGINE=server`): see [Running MidiTakt](running.md).
- **Monitor**: a list of the MIDI that comes in and goes out, with times.
- **Docs**: these pages.
- **Knobs**: whether a knob turns by dragging up and down or around its dial.
- **MIDI**: the ports found (`MIDI ✓ 3 in · 4 out`). Click it to look again.
- **▴** at the right end shows the header in one line: Panic, the project, Undo to Recall, the tempo and the engine as *cpu*. **▾** shows all of it again. A MIDI that is not connected, and an engine that is too busy, show in the one line too. Each screen keeps its own choice.

Tip: on a small screen such as an iPad, the header in one line leaves more room for the rack.

## The rack and its Tracks

Each **Track** is a row: its **name** at the left, then its modules, then a **+** to add one. A **+** under the last Track adds a Track (Alt+T).

MidiTakt works through the Tracks **from the top down**, and in each Track **from left to right**. A module sees what the modules at its left have just made; a Track sees what the Tracks above it have published. So the order on the screen is the order things happen.

## A module

![A Turing, the sequencer of the first patch](../pictures/turing.png)

- The **header** with its name. Right-click it for the module menu; drag it sideways to move the module; the triangle at its end folds the module down to its name.
- The **input slots** at its left: what comes in (a step, a pitch, a gate). Click one to connect a cable.
- **Knobs**, **buttons** and **fields** in the middle.
- The **output slots** at its right, when **show output slots** is on in the module menu. Otherwise the outputs show when you connect.

Its menu (right-click the header) is the same on every module: name, presets, **save as template** (every module of that kind you add on this screen then starts as it), copy and paste, moving, Help. See [The module menu](../working/module-menu.md).

## Moving around

- **Drag** an empty part of a Track: sideways scrolls that Track, up and down scrolls the rack.
- The **mouse wheel** scrolls the rack; **Shift + wheel** (or a sideways swipe) scrolls a Track.
- **Zoom**: Ctrl + wheel, or pinch. **Ctrl++** and **Ctrl+-** show one Track row fewer or more, **Ctrl+0** goes back to three rows.
- **PageUp** and **PageDown** go one Track up or down; **Home** and **End** jump to the start or the end of the Track under the mouse.

## Menus

The **right mouse button** (a long press on a touch screen) opens the menu of what is under the pointer: a knob, a slot, a step, a module, a Track. Each menu ends with the menus around it, from the narrow one to the wide one: **Module**, **Track**, **Project**. So from a knob you reach its module, its Track and the project without looking for them.

Every menu has **Help**: it opens the page of what the menu is about, at its place, in a new tab.

> **Tip** The left mouse button does: it turns, switches, picks. The right one tells you what you can do.

## On a touch screen

A finger does what the mouse does: a long press is the right button, a tap and then a touch-and-drag is Shift + drag, two fingers zoom. See [On a touch screen](touch.md).

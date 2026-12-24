# Several screens

## What is shared

The project is one for all: the Tracks and modules, the cables, the scenes, the memory slots, the transport. A knob turned, a module added or a Track renamed on one screen appears on every other screen within a moment.

Two people can work at the same time, even on the same module. Only on the very same control (the same knob, the same step) does the last change win. A knob you are dragging does not jump under your finger; it shows the other change when you let go.

A screen that joins gets the project as it plays now. It never brings a project of its own into a running session.

## What is each screen's own

What you look at and where you are: the zoom and scroll, the cursor, the selection, open menus, the Monitor, the clipboard and how knobs turn. Also what you fold: a folded Track or module, and which input and output slots are hidden or shown, belong to your screen. So one person can fold everything but the drums while another works on the chords.

A screen that joins starts with the project's folds. **Save** writes the folds of the screen that saves.

## Undo

**Undo** and **Redo** take back only the steps made on your own screen; each browser tab counts as a screen. A value that another screen changed since is left as it is, and the status line says so; undo again to go on back.

**Snapshot** and **Recall** are shared. A Recall brings the whole project back to the snapshot for everyone and removes the steps made after it. See [Undo, snapshot and files](../working/keeping.html).

## Files

- **Save** and **Export** write a file on the computer of the screen that asks.
- **Open** and **New** replace the project **for everyone**. The screen asks first, and the project before is kept as the snapshot, so **Recall** brings it back.
- The server keeps the project by itself: it saves it a moment after a change, and comes back with it after a restart. Nobody has to keep a screen open.

## MIDI

The MIDI ports are the server's: the devices plugged into the computer that runs MidiTakt. **Learn** listens to the server's ports. **Panic** and the transport work from any screen. To bring the devices of another computer in, see [Remote devices](remote.html).

## A lost connection

A screen that loses the server says so and takes no edits. Save and Export still write the project as it was last confirmed. The screen connects again by itself; when it is back it gets the whole project as it is now.

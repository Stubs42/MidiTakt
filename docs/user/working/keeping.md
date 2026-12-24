# Undo, snapshot and files

## Undo and redo

**Undo** (Ctrl+Z) and **Redo** (Ctrl+Shift+Z) in the header step back and forth through your changes. Enough undos lead back to the project as it was opened or saved.

With several screens each screen undoes **its own** changes. A change another screen made since stays; the status line says so.

## Snapshot and Recall

**Snapshot** keeps the project as it is now (one snapshot; a new one replaces it). **Recall** goes back to it. An undo after a recall returns to where you were, so you can try something wild and come back.

## Files

- **Project ▾ › Save** (Ctrl+S) and **Save as…** (Ctrl+Shift+S): the project as a file. **Open…** (Ctrl+O), **New** (Ctrl+Alt+N).
- **Project ▾ › Application › Projects folder…**: the folder the file dialogs start in. Below it MidiTakt keeps its kinds of files apart: *Tracks*, *Presets/<module>*, *Templates*, *Lanes*, *Sequences*.
- With the engine in the server, the server keeps the project it plays and saves it by itself now and then, so a reload or a crash loses nothing. Save to a file to keep a version of your own.

> **Tip** Projects, Tracks, presets and templates are plain files: copy them to another computer and open them there.

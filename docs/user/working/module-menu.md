# The module menu

Right-click a module's **header** (a long press on a touch screen) for its menu. Every module has the items below; many add their own at the top (a Turing its lanes, a Mix its voices). Those are on the module's page.

## Name and look

- **name**: a name of your own, shown in the header as *name [kind]*. Empty: the kind's name.
- **hide input slots**: the slots at the left fold away, for a module whose inputs you never change.
- **show output slots**: the outputs as slots at the right, so you see and pick them at a glance.
- **colour**: the module's colour, from the row of swatches.
- **salt** (modules that draw random values): the number their random values come from. Two modules with the same salt draw the same values; a new module gets a salt of its own.
- **connections ▸**: every cable into and out of the module, to follow or to cut.

## Presets and templates

- **save preset…**: the module as a file (its settings, names, colour, and a sequencer's steps and memory slots; no cables). It goes to *Presets/<module>* in the Projects folder.
- **load preset…**: a preset file into the module. Its cables stay; its device and channel stay too, as they are the setup of your machine.
- **initialize**: the module as it was added: as its template when its kind has one, else as new. Its cables stay.
- **save as template**: the module becomes the **template** of its kind on this screen. From now on every module of that kind you add (with **+**, or *add a module before / after*) starts as it: with its settings, name, colour, and its device and channel. The template is a preset file in *Templates/* in the Projects folder; the first time, {{name}} asks you for that folder.
- **remove template**: (only when the kind has one) a module of the kind is added as new again.

> **Tip** Templates are kept **per screen**, in that computer's Projects folder. A module you paste, import or duplicate keeps what it brings; only a module you add starts as the template.

## Selecting, copying, moving

- **select this module**, **select all modules**, **unselect all**: what the next copy, cut or export takes. Ctrl+click and Shift+click on headers select too.
- **copy**, **cut**, **paste after this module**: modules with their settings, also into another Track.
- **export selection…**, **import before this module…**, **import after this module…**: modules as a file, to use in other projects.
- **add a module before ▸**, **add a module after ▸**: a new module next to this one.
- **move left**, **move right** (or drag the header sideways).
- **collapse this module**, **collapse all modules**: fold modules down to their names (the triangle in the header does the same).
- **remove this module**.

## Help and the path

- **Help**: the page of this module's kind, in a new tab.
- The last lines lead to the wider menus: **Track: <name> ▸** and **Project ▸**. The menus of a knob, a slot or a step end the same way, with **Module** before them.

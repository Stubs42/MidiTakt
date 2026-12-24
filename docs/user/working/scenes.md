# Scenes and Cross

A **scene** is a set of stored values for knobs and buttons anywhere in the project: the filter of one Track, the tempo, the density of a Random. A **Cross** module morphs between two scenes as you move its fader, like the scene crossfader of a groovebox.

## Putting a value into a scene

Right-click a knob or a button and open **scenes ▸**:

- **store … in** *a scene*: the knob's value now goes into that scene (the knob joins the scene). Turning a knob never changes a scene by itself; only this item stores.
- **new scene with this value**: a new scene, with this knob in it.
- **remove from** *a scene*.
- **in** *a scene*: **fade** or **switch**. A knob that fades moves smoothly from one scene to the other; one that switches jumps in the middle, for values where a step in between is wrong (a pattern number, a channel).
- **sync to Cross**: the knob takes the value the Cross gives it now.

A push button (a Repeat's repeat) is **pushed in** a scene, or not.

A knob or button that is in a scene has a thin frame; while it stands where a Cross put it, the frame has the colour of that Cross.

## The Cross module

A slim module: the button of scene **B** at the top, a vertical **fader**, the button of scene **A** at the bottom. Click a button to pick its scene.

- Every knob that is in **both** A and B moves from A's value to B's as the fader goes from bottom to top. Buttons and choices jump in the middle. A knob that is in only one of them is not touched.
- The fader and the two scene numbers are knobs: cable them. A slow LFO on the fader morphs by itself; a lane of a Turing on **A scene** steps through scenes.
- Several Cross modules can work at once; on a knob both reach, the one lower in the rack wins.
- One drag of the fader is one step of undo.

## The Scenes module

The editor of all scenes, as a module you can put in any Track (it makes no signal):

- **widgets**: the knobs and buttons of the selected scene, drawn as on their modules, to change their stored values directly.
- **table**: all scenes side by side, one row per knob.
- The scene buttons at its left select a scene; the last one, **+**, adds one. A scene button's menu names it, colours it, copies, pastes, duplicates or removes it.
- Its inputs `scene` (a number) and `apply` (an event) let a sequencer pick a scene and write it into the knobs, with **on scene change** in its menu: *select* or *apply*.

Scenes are saved with the project.

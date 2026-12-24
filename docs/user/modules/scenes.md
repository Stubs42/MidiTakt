# Scenes

The editor of all the scenes of the project, as a module you can put in any Track. It makes no signal: it shows the scenes and changes them. See [Scenes and Cross](../working/scenes.html) for what scenes are.

## How to use it

The scene buttons at its left select a scene; **+** adds one. A scene button's menu names it, colours it, copies, pastes, duplicates or removes it. At the top switch the **view**:

- **widgets**: the knobs and buttons of the selected scene, drawn as on their modules: change their stored values right here.
- **table**: all the scenes that are on side by side, one row per knob.

**apply** writes the selected scene into its knobs at once. Cable a sequencer into `scene` (a number) to pick scenes as the music goes, and an event into `apply` to write them; or set **on scene change** (module menu) to *apply* and every new number applies its scene.

Several Scenes modules can show several scenes side by side.

{{reference}}

## Reference notes
- **in scene**: the number of the scene to select, from 1.
- **in apply**: a rise writes the selected scene into its knobs and buttons.
- **scene**: the scene it shows (1 …).
- **view**: *widgets* (the knobs of one scene) or *table* (all the scenes that are on).
- **on scene change**: what a new number on `scene` does: *select* the scene, or *apply* it too.

# Editing steps

## Drawing

Drag up and down on a step to set its value; drag across steps to paint them. A double click sets the step to the lane's default; a lane with several *defaults* ([the lane menu](settings.md)) takes the next one at each double click. The lane's **range** limits what can be drawn.

On a Turing, hold **L** and click a step to **lock** it: randomize, clear, a chance change of the loop and record leave it as it is (by hand it can still be set). L-click again to unlock it.

## The step menu

Right-click a step:

| Item | What it does |
|---|---|
| **value** | type the step's value (a note name such as `C3` in a pitch lane) |
| **set default** | the step's value becomes the lane's default |
| **lock step** | (Turing) keeps the step, as L + click |
| **insert before**, **insert after** | a new step beside this one, a copy of it |
| **record before**, **record after** | as insert, but the new step holds what each lane's input slot carries now (offered when a lane reads an input) |
| **delete** | takes the step out |
| **move here** | moves the selected steps to this step |
| **cut**, **copy**, **paste**, **paste insert** | the selected steps (or this step); paste insert makes room for them |
| **select all steps** | the whole lane |
| **fill ▸** | fills the selection: with a value, ramp up, ramp down, interpolate |
| **goto now**, **goto cue** | (Sequencer, Head) the head goes to this step at its next step, or at the cue point: see [Playing](playing.md) |

The menu ends with the wider scopes: the lane, the module, the Track, the Project.

### Which lanes an insert reaches

A lane whose **length** is *main* follows the module's length. Insert, delete, record, cut and paste insert on such a lane act on **every** main lane, so they keep one length. On a lane of its own length they act on the lanes marked **edit** (the button at the right of each lane) that have the same length and length mode, or on the clicked lane alone when its edit is off.

With the module's **length** set to *fixed*, a lane keeps its number of steps: an insert pushes the last step round to the front. With *dynamic* an insert makes the lane longer and the loop markers move with the steps.

## Selecting

- **Row select** (the dotted square at the left of a lane): click a step or drag a range in this lane. **Shift** extends the selection, **Ctrl** adds or removes steps.
- **Global select** (the dotted square at the top right): selects the same steps in every lane with the clicked lane's length and length mode.
- **Esc** (with the mouse over the lanes) or the dotted button of the edit group clears the selection.

With the mouse over a lane: **Ctrl+A** selects all its steps, **Ctrl+C**, **Ctrl+X** and **Ctrl+V** copy, cut and paste the selected steps, **Delete** deletes them. **<** and **>** in the edit group move the selection one step round the lane.

### Selection edit

How a drag on a selected step changes the others (**selection edit** › **mode**, in the lane menu and in the step menu):

- **single**: only the step you drag.
- **set all**: every selected step takes the value.
- **rubber band**: the steps near the dragged one follow it, less the further away they are. **span** is how far it reaches on either side, **curve** how it falls off (−100 only the grabbed step, 0 linear, +100 all within the span the same), **boundary** what happens at the ends of the selection (*cut*, *wrap*, *anchored*).

With a keyboard, a key held while you drag a step (or double-click it, or right-click it to type a value in the step menu) edits as another mode for that edit, on the selected steps or, with none selected, on the whole lane:

- **A**: set all.
- **1** to **8** (also on the number pad): a rubber band that moves as many steps on either side: **1** only the neighbours. Curve and boundary are the lane's.

While the mouse is over a lane, A and 1 to 8 press no button that has one of them as its key.

On a **drum hits** lane: with set all, a click on a hit button gives every step the hit of the clicked one (a double click clears them all), and a drag on a velocity gives every step that velocity (a step without a hit becomes a fixed hit). A rubber band bends the velocities of the hits near the dragged one; steps without a hit stay empty, and a hit button changes only its own step.

## The edit group

The buttons under the memory slots act on the lanes marked **edit**, on their selected steps, or on the whole loop when nothing is selected:

- **randomize**: new random values within each lane's range.
- **clear**: each step back to the lane's low value (a condition lane to *none*).
- **M** (momentary): on, randomize and clear act only while the button is held and the sequence runs, on the steps it plays; off, a click does the whole loop at once.
- The two **rotate** buttons turn the steps round within the selection (or the loop).
- **✲** opens the functions: **reverse**, **shuffle**, **euclidean** (hits spread evenly over the steps, a hit the lane's high, a rest its low).

**record** (the red button) records each lane's input into its steps while the sequence runs; the mode beside it says how: *toggle* (click on, click off), *momentary* (while pressed) or *cycle* (one round of the loop).

A lane's own **lock** button (Turing) freezes its loop: nothing changes it, not even the edit actions.

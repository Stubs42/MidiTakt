# Cross

Morphs between two **scenes**: every knob that is stored in both scene A and scene B moves from A's value to B's as the fader goes from bottom to top. Buttons and choices jump in the middle.

## How to use it

First put knobs into scenes (right-click a knob ▸ **scenes**), see [Scenes and Cross](../working/scenes.html). Then click the **A** button at the bottom and the **B** button at the top to pick the two scenes, and move the fader.

The fader and the two scene numbers are knobs you can cable: a slow Function on the fader morphs by itself, a Turing lane on **A scene** steps through scenes. Several Cross modules can work at once; on a knob both reach, the one lower in the rack wins. One drag of the fader is one step of undo.

{{reference}}

## Reference notes
- **position**: the fader: where between A (bottom) and B (top) the knobs stand. A cable on it carries the number itself.
- **A scene**: the number of scene A (the bottom of the fader).
- **B scene**: the number of scene B (the top).
- **out position**: where the fader stands, 0 … the top (16383).

# Lanes and steps

A **lane** is a row of steps. Each step holds a value: a pitch, a velocity, a controller position, a drum hit or a condition. The module plays its lanes step by step, and every lane is an output you can cable to anything that takes a value.

Four modules are built from lanes, and they share everything in this chapter:

| Module | What it is | Plays by itself |
|---|---|---|
| [Turing](modules/turing.md) | Loops that change each time round: *lock* keeps the loop, lower it lets steps be replaced, *random* says how much of that is new random values | yes |
| [Sequence](modules/sequence.md) | Lanes you edit by hand, kept in 16 memory slots: tapes for Heads to play | no: Heads read its tapes |
| [Sequencer](modules/sequencer.md) | A Sequence and a Head in one: its lanes in 16 slots, played forward by its own head, with a lead and a tail per lane and step conditions | yes |
| [Head](modules/head.md) | A play head for the tapes of a Turing or a Sequence: its own loop, direction and stride over the same steps | it plays what it reads |

## A first use

1. Add a **Clock** and a **Sequencer** to a Track. Cable the Sequencer's `step` slot to the Clock's `clock` and set its `div` to 6: one step every sixteenth.
2. Right-click lane 1's name (the number at its left) and set **show as** to *pitch*. Draw a few steps: drag up and down on them.
3. Add a **MIDI out**, pick your synth, and cable its `pitch` to the Sequencer's `value 1` and its `gate` to `value 2`. Draw some high steps into lane 2: those are the notes.
4. Turn the Clock on. The step cursor runs along the lanes.

Then click the slot **2** in the memory grid, draw something else, and right-click slot 2 › **cue restart**: at the end of the loop the Sequencer plays it.

## In this chapter

- [Editing steps](lanes/editing.md): drawing, the step menu, selecting, insert and delete, cut, copy and paste, randomize and clear, the functions.
- [The lane menu](lanes/settings.md): length, range, how the lane shows its values (pitch, drum hits, conditions …), gated, step locks, grids and files.
- [Memory slots](lanes/slots.md): the 16 slots, the edit buffer and the tape, follow, store and revert, and switching slots in time.
- [Playing](lanes/playing.md): the head, the loop markers, freeze and goto, and a Sequencer's lead and tail.
- [Step conditions](lanes/conditions.md): steps that play only on some passes, with fill, or after a random hit.
- [Songs (Sequencer)](lanes/songs.md): one Sequencer playing the slots of others, with leads and tails on time.

> **Tip** Everything that works on a Turing's lanes works on a Sequence's and a Sequencer's as well, unless a page says otherwise (a part marked *(Sequencer)* is the Sequencer's alone). What a module has on its own is on its page.

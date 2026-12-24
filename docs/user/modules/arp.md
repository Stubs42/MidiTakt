# Arp

An arpeggiator: plays a held chord as a sequence of single notes, in an order (up, down, pendulum, as played, random, or one of four orders of your own), over a cycle of fixed length and over octaves.

## How to use it

Put it after a MIDI in or Keys; `pitch`, `gate` and `velocity` find the chord by themselves. It steps on the events on `step`: the `step` of a Turing or a Head on its left finds it by itself, or cable a Clock's `clock` through a Div. **div** takes only every *n*th event. Hold a chord and it plays.

- **steps**: the length of the cycle. *auto* plays every note of the order once; a number of its own makes a cycle that repeats a pattern against the chord (**wrapped** says which octave the notes that go round take).
- **gate**: how long each note sounds, as a share of the step.
- **order** (the button): up, down, pendulum, pendulum with the ends twice, as played, random, user 1 … user 4.
- **octaves**: copies of the chord an octave up (positive) or down (negative), up to four; the order runs over all of them.
- **restart**: when the cycle starts again: *free* (never), with the *first note* of a chord, or with *every new note*.

**Your own order.** Pick *user 1* … *user 4*: the display above the knobs becomes an editor of 16 steps, a row for each note of the chord and its octaves. Click in a column to put the step on that note, click on a step to make it a rest, drag a step up or down. **view** switches the display between *edit* and *live* (what plays now).

The outputs `step` and `reset` pass the beat on, so a module after it can follow the Arp.

{{reference}}

## Reference notes
- **in pitch**: the notes of the held chord.
- **in gate**: which voices are held.
- **in velocity**: their velocities; a note plays with the velocity of its key.
- **in step**: the events that step the Arp (found by itself from a Turing or Head on the left).
- **in reset**: a rise starts the cycle again at the next step.
- **seed**: the number the random order comes from: the same seed gives the same order. Not connected: free draws.
- **div**: the Arp steps on every *n*th event of `step` (1 … 128).
- **steps**: the length of the cycle in steps; 0 (*auto*) as many as the order has notes.
- **gate**: how long a note sounds, as a share of the step (100 %: the gate still falls for a moment, so each step is a new note).
- **octaves**: copies of the chord an octave apart: positive up, negative down (not for the user orders, whose steps have octaves of their own).
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **order**: up, down, pendulum, pendulum (ends twice), as played, random, user 1 … user 4.
- **wrapped**: with a cycle of its own length longer than the chord: the notes that go round stay in their octave, go an octave up or an octave down.
- **restart**: *free*, *first note* (the first note of a new chord starts the cycle) or *every new note*.
- **view**: for a user order: the display shows the order to *edit* or the cycle *live*.
- **out gate**: one gate, each step a note.
- **out pitch**: the note of the step.
- **out velocity**: its velocity.
- **out step**: a pulse at every step of the Arp.
- **out reset**: the `reset` input, passed on.

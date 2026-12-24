# Progress

A chord sequencer. Its steps hold chords written by name (`Dm7`, `G7`, `Cmaj7`), in a home of a root and a mode. Every time the loop starts it makes a **plan**: the steps you set free may play another chord than the one written, chosen from what fits in that place, as far as the knobs allow. It puts out what Harmony puts out (the scale the chord comes from, the chord, its places for a Voice, the home scale), under the same names. So it can take Harmony's place in a patch, and the Voices and Quantizers after it find their cables by themselves.

It is two areas. On the left are the settings of the whole progression: **length** and **div**, **root**, **mode** and **center**, the list of **styles**, **cadence** and **turn**. On the right is the **chord row**, with the knobs under it that can be locked to a step.

## How to use it

1. Add a Clock and a Progress to a Track. Its `step` finds a beat of the name `step` by itself (a Turing's, a published Step); else cable it to the Clock's `clock`. Set **div** to the events per chord: on a beat of sixteenths 16 is a chord a bar (the default); straight on the Clock's `clock`, 96 is.
2. Pick a **root** and a **mode** (C, major to begin with).
3. Move the mouse over the chord row and type: `C` Enter, `Am` Enter, `F` Enter, `G` Enter. Each Enter writes the chord and moves to the next step.
4. Cable `pitch` and `gate` to a MIDI out and start the Clock: you hear the chords as plain notes. For real voicings, put a Voice after it: it finds `child scale`, `chord positions` and `center` by name.
5. Click the step numbers 2 and 3 so they light (*free*), and turn **span** up to 2 or 3. Now every round may play another chord on those steps: Em for C, Dm for F, as close as span lets it.

## The chord row

Each step has three parts.

- **On top, the chord written there**, in an entry field. Type a name and press Enter. Escape takes the typing back, and an empty field leaves the step empty. The usual spellings are understood: `Dm7`, `D-7`, `Dmin7`, `CΔ7`, `Bø`, `B°7`, `C7#9`, `F#m7b5`, `Bb`. An **empty step** means "the chord before goes on": a chord over four steps is written once, and the plan treats it as one chord. The steps after it show that chord dimmed.
- **In the middle, the chord the plan plays** in this round, the dot and the triangle. **Hold the dot** to hear the step's chord on `pitch` and `gate`, also while the Clock is stopped. **The triangle ▲** writes the plan's chord into the step; it shows only where the plan plays something else than what is written.
- **At the bottom, the step number**, which is the step's switch. Lit, the step is **free**: the plan may change it. Dark (the default), it plays as written.

The step that plays now is marked. A small dot under a step means a knob is locked on it. A ring means a **fixed point**: span is locked to 0 there, so the plan must meet it.

**With the mouse over the row**, a letter A … G starts a chord name on the step with the cursor. Enter opens the chord that is there for editing, Delete empties the step, and the arrow keys move the cursor. A click on a step puts the cursor on it; another click on the same step takes the cursor away.

**Roman numerals** (module menu) shows each chord's numeral under its name, counted from the root of the home.

### The step menu

A right-click on a step ranks the chords for that place, from a table counted over many songs. The chords around the step are the context. Each entry shows the name, what the chord is there (*the dominant of G*, *borrowed from C minor*) and its numeral.

- **clear**: empty the step.
- **The tonic** of the home, always in the same place.
- On a step that holds a chord: **instead of …**, the chords that could replace it; then **fits here**, other chords for the place. On an empty step: only **fits here**.
- The methods as submenus: **substitute**, **colour**, **borrow**, **lead into**, **cadence**, **turnaround**. Each offers what that method would put here. An entry may write several steps (a ii–V into the next chord), as one step of the undo. It never writes over a step that holds a chord and is not free.
- **chords of the home**: every chord of the home, as a plain list.

The ranking follows the step's knobs: **max notes**, **signature**, **tension**, **surprise** and the **styles**.

## The plan

At every start of the loop Progress plans the round, from the first step to the last. A step that is not free plays as written. A free step keeps its chord, or takes one of the best ranked chords for its place, with the chords planned before it and the written ones after it as the context.

How far a free step may go is a **harmonic distance**: how far the notes move, plus how far the chord leaves the home. **span** cuts off what is too far (0: the step stays as written). **rise** shapes the chances over the distance, as the curve of a Quantizer does. **temp** says how strictly the ranking counts: low, only the best ranked chords; high, more and more of the others (span and rise still limit).

The methods lift the chords they propose. At 0 they are off.

- **substitute**: another chord of the home with the same function (C ↔ Am ↔ Em, F ↔ Dm, G ↔ Bdim), or the relative a third away.
- **borrow**: chords from outside the home, from the modes on the same root (Fm or B♭ in C major).
- **lead into**: chords that lead into the next one, as a secondary dominant or a ii–V. They go only into the empty steps of a chord that goes on: Progress never shortens a written chord. It is read on the step that is led into.
- **cadence**: a cadence into the fixed points. It belongs to the whole progression and cannot be locked.
- **turn**: a turnaround at the end of the loop, back into the first step. It cannot be locked either.

**colour** is the chance that a chord the plan chose gets a richer chord on the same root (Cmaj7, Cadd9, Am9). It acts even with span at 0.

The **seed** input decides the draws. Without a cable, or at 0, every round is a new variation. A number gives the same rounds after every reset.

## Locks

The knobs on the right (span, rise, style, signature, colour, max notes, tension, surprise, substitute, borrow, lead into, temp) can be **locked to a step**, as on Elektron machines: the locked value overrides the knob and its cable on that step.

- Put the cursor on a step, right-click a knob ▸ **lock to step n**. Turn the knob while the cursor is on that step to change the lock; ▸ **unlock step n** takes it away again. ▸ **remove all locks** removes the knob's locks on every step.
- While the cursor is on a step, a knob locked there shows its locked value on a brighter background.
- While the mouse is over a knob, the steps where it is locked light up in the chord row.
- **autolock** (in the edit group beside the memory slots): on, any lockable knob turned while a step has the cursor is locked to that step.

Span locked to 0 makes a step a fixed point: a free step around it is planned to arrive there, and **cadence** aims at it.

## Memory slots

Progress has sixteen memory slots, as the Turing and the Sequencer do; see [Memory slots](../lanes/slots.html) for the buttons, the slot menu and [switching in time](../lanes/slots.html#switching-in-time). A slot holds the whole editing area: the chords, the free steps, the knobs and the locks. **store** also keeps the plan as it plays now, so a load plays it as it was.

- **follow** on (the default): what you edit plays.
- **follow** off: you edit offline. The module plays on, and your edits are heard after a store and a load, or when follow is on again. The **dice** button then throws a new plan for the editor only; what plays does not change.
- What differs from the slot last loaded or stored is **red**: knobs, styles, steps, and the plan's chords shown.
- **freeze** on: the step events are ignored, the chord holds and no `step` goes out. `reset` and `mem` still act.

The edit group beside the slots also has **clear** (every step empty, no locks), **◀ ▶** (shift the progression one step, round its length, the locks going along) and ⚙ with **reverse**. **follow**, **dice** and **freeze** are there too.

## Styles

The list on the left holds the styles that count in the ranking (pop, rock, jazz, soul, blues and more). The **+** adds one; a click on a style removes it. The **style** knob is their weight: 0 ignores them, 100 % counts only the songs of those styles.

{{reference}}

## Reference notes
- **in step**: the beat: on every *div*-th event the progression moves one step.
- **in reset**: back to the first step.
- **seed**: the draws of the plan: no cable or 0, a new variation every round; a number, the same rounds after every reset.
- **in mem**: the number of a slot (1 … 16); what a change does is set by *slot change*. The first number it gets only selects the slot.
- **sync n**: a sync source for *cue at* (a bar, a phrase).
- **root**: the root of the home. The chords are stored relative to it, so a new root transposes the progression.
- **length**: the steps of the progression (1 … 64).
- **div**: a step on every *n*th event of `step` (16: a bar of sixteenths).
- **center**: the pitch center: the scales and chords that come out lie in the octave from their tonic up that contains this note.
- **span**: the farthest harmonic distance a free step may go from what is written (0: as written; locked to 0, a fixed point).
- **rise**: how the chances spread over the distance: low, the close chords; high, the far ones.
- **style**: the weight of the styles chosen in the ranking (0: ignored).
- **signature**: the weight of the mode's character in the ranking (the flat sixth of Aeolian, the sharp fourth of Lydian; 0 off, 100 % twice the default).
- **max notes**: the most notes a chord may have: 3 triads, 4 sevenths, 5 ninths, 6 elevenths and thirteenths, 7 all.
- **colour**: the chance that the plan makes a chord richer on the same root.
- **tension**: which chords the ranking prefers: less, consonant ones; more, tense ones (sevenths, diminished, altered).
- **surprise**: how bound the ranking is to familiar phrases: 0, the long runs of chords as songs play them; 100 %, only the neighbours count.
- **temp**: how strictly the plan follows the ranking: less, the best ranked chords; more, the ranking counts less and less.
- **substitute**: how much the plan prefers chords of the same function.
- **borrow**: how much the plan prefers chords from outside the home.
- **lead into**: how much the plan prefers chords that lead into the next one, in the empty steps before it.
- **cadence**: how much the plan prefers cadences into the fixed points.
- **turn**: how much the plan prefers a turnaround at the end of the loop.
- **listen**: the step that is heard while its dot is held (set by the page).
- **dice**: the seed of the editor's plan with follow off (thrown by the dice button).
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **mode**: the mode of the home: the seven modes of major, harmonic minor, melodic minor and harmonic major, the two diminished scales and whole tone.
- **Roman numerals**: on, the numeral of each chord under its name.
- **follow**: on, the editor plays; off, you edit offline.
- **freeze**: on, the steps are ignored and the chord holds.
- **slot change**: what a click on a slot or a change on `mem` does: *ignore*, *play now*, *cue restart* or *cue legato*.
- **cue at**: where a cue lands: the end of the progression, every *cue steps* steps, or a rise on a sync input.
- **cue steps**: the steps between cue points for *cue at* steps.
- **mother scale**: the notes of the home from its root up, for melodies that keep to the home across the chords.
- **mother weights**: their weights: the root and the notes that give the mode its character 100, the others 64.
- **child scale**: the scale the chord is drawn from (D7 in C: D Mixolydian), from its tonic up.
- **child weights**: their weights: the notes of the chord 100, the others 40; for melodies that follow the chord.
- **child chord**: the chord that plays.
- **chord gates**: one high gate for each note of the chord.
- **chord positions**: the places of the chord in the child scale (from 1), for a Voice.
- **out center**: the pitch center, for a Voice.
- **scale change**: an event when the child scale changes.
- **chord change**: an event when the chord changes.
- **pitch**: the chord as plain notes: the chord that plays, or the step whose dot is held.
- **gate**: high while it plays or a dot is held; it goes low for a moment at each step, so every chord is a new note.
- **out step**: the `step` input, passed on (none while frozen).
- **out reset**: the `reset` input, passed on.
- **out mem**: the slot that plays.

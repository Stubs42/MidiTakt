# Modular in ten minutes

You know MIDI: notes, velocities, controllers, a clock. A modular rack takes those apart into **signals** on **cables**, and lets you change each one on its way. This page is all you need to start patching in MidiTakt.

## Modules and cables

A **module** does one thing: keep time, make a melody, keep notes in a scale, send them to a synth. It has **input slots** at its left and **outputs** at its right. A **cable** takes an output to an input. That is a **patch**.

In MidiTakt a Track is a row of modules, and most cables run **from left to right**. Many find their way by themselves: an input on **auto** takes the nearest output of the same name at its left. A MIDI out's `pitch` finds the pitch of the module before it.

## Time: clock and steps

The **Clock** gives **24 ticks to a quarter note**, as MIDI clock does. A sequencer moves one **step** each time it gets a tick, or every few ticks: its **div** sets how many. div 6 is a sixteenth, div 12 an eighth, div 24 a quarter.

That is why a sequencer's `step` input gets a cable from the Clock's `clock` output.

## The three parts of a note

A MIDI note is three things at once, and a modular keeps them on three cables:

- **gate**: whether a key is held. **High** means held, **low** means let go. A note starts when the gate goes high and ends when it goes low.
- **pitch**: which key. A note name such as C3; a knob shows it as one.
- **velocity**: how hard. 0 … 127, as in MIDI.

A **MIDI out** puts them back together: it plays a note when its `gate` rises, at the `pitch` and `velocity` on its other slots. A new pitch while the gate stays high plays a new note too; two steps of the same pitch with the gate high are one long note (a lane's **gated** splits them).

So a melody is a **pitch** cable and a **gate** cable, often from two lanes of one sequencer: one says which notes, the other when.

## Events

An **event** is a moment, not a level: a clock tick, a step, a reset, a start. A `reset` input sends a sequencer back to its first step whenever an event comes in.

> **Tip** A slot's icon says what it takes: a pulse for a gate, a note for a pitch, ⊥ for an event, a wave for a value.

## Values and modulation

Everything else on a cable is a **value**: an amount, from nothing to full. Inside MidiTakt a value runs from 0 to 16383 (14 bits, finer than MIDI's 0 … 127); every knob shows it in the unit that makes sense: a percentage, a note, milliseconds, 0 … 127.

**Modulation** is a value that moves: an **LFO** (a slow wave), an **envelope** (a curve on each note), a random value. Cable it into a **knob**, and the knob moves with it.

## Knobs take cables

Almost every knob can take a cable (right-click it: **connect to ▸**). What the cable does to the knob is the knob's **cable mode**:

- **offset** (the start): the cable is added to where the knob stands.
- **attenuate**: the knob sets how much of the cable gets through.
- **relative** and **center**: the cable moves the value around the knob's position.
- **locked**: the cable alone sets the value.

Hold **S** and drag a connected knob to set how strongly the cable acts.

## Voices: more than one note on a cable

A cable can carry a **list** of values, one per **voice**. A chord is a list of pitches with a list of gates and of velocities beside it. A MIDI in gives the keys you hold as voices; a MIDI out plays each voice as its own note. Most modules work on every voice at once: a Quantizer keeps each note of a chord in its scale.

## The order of things

Each time something happens (a tick, a key), MidiTakt goes through the whole project once: the Tracks **from the top down**, each Track **from left to right**. A module sees what the modules at its left have just made. So put the source at the left and what changes it after it.

To use one Track's output in another, a **Publish** module gives it a name; every Track **below** can take it.

## Try it

[A first patch](start/first-patch.md) is all of this in five modules: a clock, steps, a pitch lane and a gate lane, and a MIDI out that makes notes of them.

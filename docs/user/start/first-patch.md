# A first patch

A melody that keeps changing, played on a synth of your own: a **Clock**, a **Turing** sequencer and a **MIDI out**. Connect the synth to the computer first (USB, or a MIDI interface), and start {{name}} as [Running {{name}}](running.md) says.

## Step by step

1. **A new project**: Project ▾ › New (Ctrl+Alt+N). It has one empty Track.
2. **A Clock**: click the **+** at the end of the Track and pick **Clock**. Its device is *internal*: a tempo of its own, 120 bpm. Click its **run** button so it shows *on*.
3. **A Turing**: click **+** again and pick **Turing**. Click its **step** slot (the first slot on its left), then the Clock's **clock** output. Set the Turing's **div** knob to **6**: the Clock gives 24 ticks to a quarter note, so the Turing now steps in sixteenths.
4. **The lanes**: a Turing plays lanes of steps. Right-click the number at the left of a lane for its lane menu.
   - **Lane 1** is the melody. Set **show as** to *pitch*. Open the menu again, type `C3 C5` into **range** (the lowest and the highest note) and press Enter.
   - **Lane 2** is the rhythm. Switch its **gated** on, so every high step is a note of its own.
5. **Fill them**: click **randomize** (under the memory slots). Both lanes fill with random values in their ranges.
6. **A MIDI out**: click **+** and pick **MIDI out**. Pick your synth in its **device** field and set the **channel** your synth listens to. Click its **pitch** slot, then the Turing's **cv 1** output; click its **gate** slot, then **cv 2**.

![The first patch: a Clock, a Turing with its two lanes filled, a MIDI out](../pictures/screen-first-patch.png)

You should hear a melody of sixteenths between C3 and C5. Open the **Monitor** in the header to see the notes going out.

> **Note** No sound? Look at the Monitor: if notes go out, check the synth's MIDI channel and input. If none go out, is the Clock running, and are the Turing's step and MIDI out's gate connected?

## What to try next

- Turn the Turing's **lock** knob: at the top the loop repeats as it is; lower, it changes more and more. **random** sets how much of a change is new random values. Hold **L** and click a step to keep it whatever happens.
- Change the Clock's **tempo**, or the Turing's **length** and **div**.
- **Keep the notes in a scale**: right-click the Turing's header and use **add a module after** to put a **Scale** (a small keyboard: click the notes of your scale) and then a **Quantizer** after it. Connect the Quantizer's **pitch** to the Turing's **cv 1**, and its **scale** to the Scale's **pitch**. Double-click MIDI out's **pitch** slot: it goes back to *auto* and takes the Quantizer's pitch, the nearest pitch at its left.
- **Save** the project: Ctrl+S.

Then read on: [Lanes and steps](../lanes.md) for everything a Turing's lanes can do.

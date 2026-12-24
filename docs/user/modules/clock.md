# Clock

The tempo and the transport. With its device on *internal* it keeps a tempo of its own and starts with its **run** button; with a MIDI device it follows that device's clock, start and stop.

## How to use it

Put a Clock at the start of the first Track. Cable its `clock` into the `step` of a sequencer and set the sequencer's **div**: the Clock gives **24 ticks to a quarter note**, so div 6 is a sixteenth, div 12 an eighth, div 24 a quarter.

To use one Clock in every Track, publish its `clock` (and `bpm`) with a **Publish** module: the Tracks below find them.

To follow a drum machine or a DAW, pick it as the **device**: the Clock then runs when the device runs.

> **Tip** The header shows the tempo of the first Clock and whether it runs.

{{reference}}

## Reference notes
- **tempo**: the tempo of the internal clock, in beats per minute (only with the device *internal*).
- **device**: *internal*, or the MIDI input whose clock and transport the Clock follows.
- **run**: starts and stops the internal clock. Takes a cable: a gate starts it while high.
- **clock**: one tick for every 24th of a quarter note: the step of the sequencers.
- **start**: an event when the transport starts from the beginning.
- **stop**: an event when the transport stops.
- **continue**: an event when the transport goes on from where it stopped.
- **running**: high while the transport runs.
- **bpm**: the tempo as a value (all the way up is 300 bpm), for modules that work in time with it.
- **position**: the ticks since the start, as the song position of a device.

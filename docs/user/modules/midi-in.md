# MIDI in

Notes, controllers, pitch bend, aftertouch and program changes from a MIDI device: a keyboard, a controller, another sequencer. The keys that are down come out as **voices** of `gate`, `pitch` and `velocity`.

## How to use it

Pick the **device** and the **channel** it plays on. Put the modules that change the notes after it and a **MIDI out** at the end: what you play goes through them.

- **voices** sets how many keys sound at once: 1 is a single line (the last key down), more give chords, each key a voice of its own.
- A controller or a key you want as a cable of its own gets a **row**: click the **+** slot and pick *controller* (a number) or *key* (a note). The row is an output with its name.
- Controllers that no row takes pass through on `ccnumber` / `ccvalue` and `controllers`, so a MIDI out right after the MIDI in sends everything on.

A Track may have several MIDI ins, each on its own device and channel.

{{reference}}

## Reference notes
- **channel**: the MIDI channel it listens to, 1 … 16.
- **voices**: how many keys sound at once (1: the last key down).
- **device**: the MIDI input.
- **gate**: high for each key that is down, one voice per key.
- **pitch**: the note of each key that is down.
- **velocity**: how hard each key was struck.
- **ccnumber**: the numbers of the controller messages that came in and no row took (with `ccvalue`, one per message).
- **ccvalue**: their values.
- **controllers**: those controller messages as they came, for a MIDI out to pass on.
- **pitchbend**: the pitch bend wheel (the middle is no bend).
- **aftertouch**: the pressure on the keys.
- **modwheel**: the modulation wheel (controller 1).
- **program**: the number of the last program change.
- **bank msb**: the bank select (controller 0) that came last.
- **bank lsb**: the fine bank select (controller 32) that came last.
- **program change**: an event when a program change comes in.
- **sysex**: system exclusive messages, as they came.
- **system**: the other system messages of the device, as they came.
- **clock**: the device's clock ticks (24 to a quarter note), as a Clock gives them.
- **start**: an event when the device starts.
- **stop**: an event when the device stops.
- **continue**: an event when the device continues.

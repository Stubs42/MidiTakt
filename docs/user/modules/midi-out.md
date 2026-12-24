# MIDI out

Plays a MIDI device on a channel: notes from the voices of `gate`, `pitch` and `velocity`, and pitch bend, aftertouch, the mod wheel, controllers, program changes and clock.

## How to use it

Put it at the end of a Track. Pick the **device** and the **channel** of your synth. Its slots are on **auto**: they take the gate, pitch and velocity of the modules at their left.

- A note starts when a voice's gate rises, and a new pitch with the gate high is a new note. Several voices are a chord.
- No velocity cable: the notes play at velocity 100.
- **add CC row** (module menu): a controller of its own, with its number, as an input you can cable (an LFO into a filter cutoff).
- `pan` is not on auto: cable it to send controller 10.
- It also forwards the clock and transport it gets (`clock`, `start`, `stop`, `continue`), so a drum machine can follow.

{{reference}}

## Reference notes
- **channel**: the MIDI channel it sends on, 1 … 16.
- **device**: the MIDI output.
- **aftertouch**: how `aftertouch` goes out: *channel* pressure (the highest voice that is down) or *poly* pressure (each note its own).
- **gate**: starts a note when it rises, ends it when it falls, per voice.
- **pitch**: the note of each voice.
- **velocity**: how hard each note is played (none: 100).
- **pitchbend**: sent as pitch bend.
- **in aftertouch**: sent as aftertouch, as the choice **aftertouch** says.
- **modwheel**: sent as the mod wheel (controller 1).
- **controllers**: controller messages as they are (a MIDI in's `controllers`), passed on.
- **pan**: sent as controller 10 (not on auto).
- **program**: the program number to send.
- **bank msb**: the bank select (controller 0) sent before a program change.
- **bank lsb**: the fine bank select (controller 32) sent before a program change.
- **program change**: an event sends the program change.
- **sysex**: system exclusive messages, passed on.
- **system**: other system messages, passed on.
- **clock**: clock ticks, passed on to the device.
- **start**: passed on as start.
- **stop**: passed on as stop.
- **continue**: passed on as continue.
- **sync**: an event sends at once the controller values it holds back (it spaces controllers 40 ms apart); cable a step to it.

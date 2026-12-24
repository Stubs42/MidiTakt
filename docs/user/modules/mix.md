# Mix

A performance bank for the channels of a Track: a **mute**, a **solo**, a **level** and a **pan** for each channel. A press does not switch at once: it is armed and lands on the next **sync event** you chose (the next bar, the next step), so a drop always falls on the beat. Sixteen **memory slots** store whole banks.

It makes no sound: it gives five lists, one voice for each channel. A Track takes its own channel out with a [Mix Connect](mix-connect.html) and sends it to its MIDI out (the notes muted, volume CC, pan CC).

## How to use it

1. Add the channels: **Add Voice** in the module menu (or the menu of a column's head). Each channel is a column with a mute, a solo, a fader and a pan. Name and colour a channel in its head's menu; drag a head to move its column (its voice number stays).
2. Cable your sync sources into `sync 1` … `sync 6` (a Clock's bar, a Div, a Turing `step`) and turn **sync** to the one that should land the presses.
3. In each Track, put a [Mix Connect](mix-connect.html) before the MIDI out, with its **channel** at the channel's voice number (shown in the head). Cable the Mix's `gates`, `volumes` and `pans` into it: a muted channel plays nothing, and `volume` and `pan` go to the MIDI out's CC 7 row and `pan`. (An Index on each list does the same by hand.)

**A press** blinks between how the button stands and how it will stand (red) until the sync lands it. **hold** on: the sync inputs are ignored and presses only arm; **Sync** lands everything at once, whenever you like. A **solo beats a mute**, and several channels can be soloed.

**The memory:** pick a slot, **store** the bank into it, **load** it (armed like a press). **volume** on: a store and a load include the faders and pans too; off, they are left alone. **clear** empties the slot. With **Load on slot change** a number on `mem` loads its slot.

**Reference lists:** a list on `mutes`, `solos` or `volumes` writes the control of each channel whenever its voice changes (another Mix, a Turing lane, a Scenes list); the hand can still press or ride it in between.

{{reference}}

## Reference notes
- **sync n**: a sync source (`sync 1` … `sync 6`): only the one the sync knob points at lands the presses.
- **in sync**: the Sync button, or an event: lands everything armed at once, whatever the sync knob says and also while hold is on.
- **in mutes**: a list that sets the mute of each channel (voice 0 is the first channel) when its voice changes.
- **in solos**: a list that sets the solos the same way.
- **in volumes**: a list that sets the levels the same way; a channel past the end of the list keeps its fader.
- **in mem**: the number of the memory slot to select (1 … 16); with *Load on slot change* it loads it too.
- **load**: a rise loads the selected slot, as the load button does.
- **mute n**: a cable on a channel's mute button: a rise presses it.
- **solo n**: a cable on a channel's solo button: a rise presses it.
- **sync**: which of the six sync inputs lands the presses (1 … 6).
- **level**: a channel's fader, 0 … 127 (100 is unity).
- **pan**: a channel's pan: 0 left, 64 the middle, 127 right. Written only by the hand or a cable, never armed.
- **hold**: on, the sync inputs are ignored: presses only arm, Sync lands them.
- **volume**: on, store and load include the faders and pans; off, they are not touched.
- **Load on slot change**: on, a new number on `mem` loads its slot (not only selects it).
- **gates**: one gate per channel: high while that channel is heard (soloed, or not muted and no solo on).
- **out volumes**: one level per channel.
- **pans**: one pan per channel.
- **out mutes**: the mute of each channel as pressed (before the solos have a say).
- **out solos**: the solo of each channel.
- **out mem**: the selected memory slot.

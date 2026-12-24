# Integra

A tone browser and control panel for a Roland INTEGRA-7. Pick a tone by name and send it as a program change, put the controllers that tone listens to on the panel as knobs, and keep your own **local presets**: a tone with its controller settings, called up by a program change of its own. With the SysEx cables patched, **Part edit…** reads and writes the part's settings in the device.

It sits between a MIDI in (or anything that sends program changes) and the MIDI out of the INTEGRA-7's part. What it does not send itself, it passes on.

## How to use it

1. Put a MIDI out on the channel of an INTEGRA-7 part at the end of a Track, and an Integra in front of it. Its `program`, `bank msb`, `bank lsb` and `program change` find the MIDI out's slots by themselves.
2. Click **Browse…**. Pick a tone from the list and click **Send**, or press Enter.
3. Back on the panel (**Done**), click **Add control…** and pick a controller: the knob appears on the panel, and its output is offered to the MIDI out.
4. On the MIDI out, **add CC row** with the same number and cable the knob's output to it.

## The panel

The top line shows the tone: its name, type, category, bank, program, bank MSB and LSB. Then come the buttons:

- **Browse…** opens the tone browser.
- **Send** sends the tone (bank select and program change).
- **Add control…** lists the controllers the selected tone documents first, then all 128 MIDI CCs with what the INTEGRA-7 does with each. A control already on the panel is greyed.
- **New** makes a local preset of the tone and the knobs as they are; on a local preset the button is **Save** and stores the changes into it.
- **Preview** plays the INTEGRA-7's preview phrase of the tone on the part; **Stop preview** ends it. It needs the SysEx output cabled (see below).
- **Part edit…** opens the device editor.

Under it are the controls, three to a column. A control the tone does not use is dimmed, or hidden with **hide unavailable controls** (module menu). Right-click a control ▸ **Remove control** to take it away.

## The browser

- **Category** or **Type / Bank**: how the filters are ordered.
- **Search tones**: type a part of a name; Enter sends the first match; the down arrow goes into the list.
- The filters for category, type and bank. The bank **Local Preset** lists your local presets.
- **Send while browsing**: every tone you move to is sent at once, so you hear it while you step through the list with the arrow keys.
- **Expansion A … D**: which expansion is loaded into each of the four slots of your INTEGRA-7 (SRX-01 … SRX-12, ExSN1 … ExSN6, ExPCM). Tones of an expansion that is not loaded are hidden, or shown greyed with **show unavailable tones** (module menu), and cannot be sent.

## Local presets

A local preset is a tone with the values of its knobs, under a name and an address of its own (bank MSB 127, an LSB and a program). In the bank **Local Preset** of the browser you can change its name, category and address, duplicate it (⧉) or delete it (🗑︎). Its row also shows the tone it calls up.

When a program change comes in on the inputs with a local preset's address, the Integra sends that preset's tone instead, then its knob values, and the knobs on the panel move to them. So a sequencer that sends MSB 127, LSB 0, program 1 calls up a tone *and* its filter settings. Program changes that match no local preset are passed on as they came.

## The device editor

**Part edit…** reads and writes the settings of a part in the device: **Part**, **Part EQ** and **MFX**. It needs two SysEx cables: the MIDI in's `sysex` (from the INTEGRA-7) into the Integra's `sysex` input, and the Integra's `sysex` output to the MIDI out's `sysex`.

- Pick the **part** (at first the channel of the MIDI out after it) and the **device ID** (17 unless you changed it on the device).
- **Read** asks the device for the group's values. A changed value is sent at once. These are the temporary settings of the part: store them on the device if you want to keep them there.
- **Pin** puts a parameter on the panel as a control. Turning it, or cabling a value into it, writes the parameter by SysEx (one message every 20 ms at most).
- **Done** goes back to the panel.

{{reference}}

## Reference notes
- **in program**: the program number of a program change coming in.
- **in bank msb**: its bank select (controller 0).
- **in bank lsb**: its fine bank select (controller 32).
- **in program change**: an event: a program change comes in. It calls up a local preset with that address, or is passed on.
- **in sysex**: the device's answers, for the device editor (from a MIDI in).
- **out program**: the program number to send (a MIDI out's `program`).
- **out bank msb**: the bank select sent before it.
- **out bank lsb**: the fine bank select sent before it.
- **out program change**: an event: send the program change.
- **out sysex**: what the device editor and the pinned controls write (to a MIDI out).

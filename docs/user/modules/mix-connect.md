# Mix Connect

One channel of a [Mix](mix.html), applied to a Track. It lets the Track's notes through while its channel is heard and stops them while it is muted, and gives the channel's volume and pan for the MIDI out.

## How to use it

1. Put it in a Track before the MIDI out. Its `gate`, `pitch` and `velocity` take the notes at its left by themselves.
2. Set **channel** to the channel's voice number, as the Mix shows it in the channel's head (0 is the first).
3. Cable the Mix's `gates`, `volumes` and `pans` into its inputs of the same names (from another Track: publish them).
4. On the MIDI out, **add CC row** 7 and cable `volume` to it; cable `pan` to the MIDI out's `pan`.

A mute or a solo that lands cuts the notes that sound. A note held through the mute stays silent until the next hit, so nothing comes back in the middle of a note. Pitch and velocity pass on unchanged.

Without a `gates` cable the notes pass as they are. With a cable but no voice at the channel (a Mix with fewer channels), the Track is muted. Without a volume or pan at the channel, `volume` and `pan` give nothing, and the MIDI out sends no controller.

{{reference}}

## Reference notes
- **in gate**: the notes' gates, per voice.
- **in pitch**: the notes' pitches, passed on.
- **in velocity**: the notes' velocities, passed on.
- **gates**: the Mix's `gates`: one gate per channel, high while that channel is heard.
- **volumes**: the Mix's `volumes`: one level per channel.
- **pans**: the Mix's `pans`: one pan per channel.
- **channel**: which place of the three lists is this Track's (0 … ; a cable gives the number as it is, as on an Index).
- **out gate**: the gates, low while the channel is muted and for a note held through a mute.
- **out pitch**: the pitches.
- **out velocity**: the velocities.
- **volume**: the channel's level (to a CC 7 row).
- **pan**: the channel's pan (to the MIDI out's `pan`).

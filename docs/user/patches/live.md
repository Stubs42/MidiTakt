# A live set

A few Tracks play, and you shape the set while it runs: a **Mix** mutes, solos and fades the Tracks on the bar, and **scenes** change many knobs at once.

## The Mix

1. In the first Track, after the Clock, add a **Div** with its `clk` cabled to the Clock's `clock` and **div** at 96 (one event a bar), and a **Mix**. Cable the Div's output into the Mix's `sync 1` and set **sync** to 1.
2. **Add Voice** in the Mix's menu once for each Track that plays (drums, bass, chords, melody). Name the channels in their heads' menus.
3. **Publish** the Mix's `gates`, `volumes` and `pans`.
4. In every Track that plays, put a **Mix Connect** before its MIDI out. Set its **channel** to that Track's channel of the Mix (the number in the channel's head) and cable its `gates`, `volumes` and `pans` to the published names. On the MIDI out, **add CC row** 7 and cable `volume` to it, and cable `pan` to `pan`.

A press on a mute or a solo now blinks until the next bar, then lands. The faders send CC 7 to each Track's synth. Store a few banks of mutes in the Mix's memory slots and load them for the parts of the set.

## Scenes

A scene holds the values of many knobs. Put the knobs of a build-up into one (the Turing's **lock**, a filter CC, the Drums' **heat**), and the drop into another. A **Cross** slides between two scenes with one control, so one fader on a MIDI controller takes the whole set from the build-up to the drop. See [Scenes and Cross](../working/scenes.html).

## Further

- Map a Mix's buttons and a Cross to a MIDI controller (**controller: learn** in their menus).
- Run the set with friends on their own screens: [Playing together](../together.md).

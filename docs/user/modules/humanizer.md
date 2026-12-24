# Humanizer

Varies every hit a little: its time by some milliseconds, its velocity by some steps. Playing that no longer sounds like a machine.

## How to use it

Put it after the note source; `gate`, `pitch` and `velocity` find their cables by themselves. Turn **timing** for how far a hit may come late, **velocity** for how far its velocity may move. Each new hit draws both anew; both ends of a note move by the same delay, so its length stays.

Cable a value into `delay` to give every voice a delay of its own around which it varies: a groove that is also loose.

{{reference}}

## Reference notes
- **in gate**: the hits; each rise draws a new time and velocity.
- **in pitch**: the notes, delayed with their gates.
- **in velocity**: the velocities the variation is around.
- **delay**: a base delay for each voice, in milliseconds (0 … 127). Not connected: 0.
- **timing**: how far a hit may move from its base delay, in milliseconds (never earlier than the hit itself).
- **velocity**: how far the velocity may move up or down (it stays within 1 … 127).
- **out gate**: the hits, a little late.
- **out pitch**: the notes.
- **out velocity**: the varied velocities.

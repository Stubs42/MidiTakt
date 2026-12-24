# Echo

Echoes of notes: every note comes again a few times, later, quieter, and panned left and right. A MIDI delay that works on the notes, so the echoes go to the same synth and can be shaped by every module after it.

## How to use it

Put it in a Track after the note source; its `pitch`, `gate` and `velocity` find their cables by themselves. Cable the Clock's `clock` into `clock` to count the time in sixteenth notes; without it the time is in milliseconds.

The display on the right shows the note at the top and its echoes below it at their times, with a line for how loud (or how far panned) each one is. The three rows of knobs:

- **delay row**: **count** (how many echoes; 0 is off), **time** (the distance between two echoes) and **accel** (each gap shorter, like a bouncing ball, or longer).
- **velocity row**: **falloff** (how much quieter each echo is), **vel curve** (how that bends along the echoes) and **long notes** (what happens when a note is longer than the gap).
- **pan row**: **pan** (how far the echoes spread), **pan curve**, **first echo** (which side the first goes to) and **shape** (how the spread runs along the echoes).

Cable its `pan` output to a MIDI out's pan (CC 10). Cable the Clock's `stop` into `reset` to cut the echoes when the music stops.

**Multitap** (module menu: *multitap inputs*): three list inputs make a pattern of the echoes, one value per echo: `velocities`, `pans` and `delays`.

{{reference}}

## Reference notes
- **in pitch**: the notes to echo.
- **in gate**: their gates.
- **in velocity**: their velocities; the incoming velocity is 100 % for the falloff.
- **in pan**: the pan of the notes, the centre the echoes spread around. Not connected: the middle.
- **clock**: the ticks of a Clock; the time counts in sixteenth notes. Not connected: the time is in milliseconds. When the ticks stop, the echoes play out.
- **reset**: a rise ends every echo that sounds and drops those still to come.
- **seed**: the number the random pans (first echo: random) come from. Not connected: free draws.
- **velocities**: multitap: the share of the velocity for each echo (0 is a rest). The longest connected list sets the number of echoes.
- **pans**: multitap: the pan of each echo around the centre.
- **delays**: multitap: the distance before each echo, as values of the time knob.
- **count**: how many echoes (0 … 8); 0 lets the notes pass without echoes.
- **time**: the distance between two echoes: 1 … 64 sixteenths with a clock (1 … 128 thirty-seconds with the step unit 1/32), else 50 ms … 4 s.
- **accel**: above 0 each gap is shorter than the one before (a bouncing ball), below 0 longer; 0 keeps them equal.
- **falloff**: how much quieter each echo is than the one before.
- **vel curve**: the bend of the falloff: 0 straight, below it the first echoes drop fast, above it the last ones.
- **long notes**: a note longer than the gap: *retrigger* (each echo cuts the one before), *prolong* (they run into one long note), *no echo* (no echoes for it) or *skip* (echoes due while one sounds are left out).
- **pan**: how far the echoes are panned from the note (0 none, 100 % the full side).
- **pan curve**: how much of the pan is left at each echo: +100 % all the same, 0 a straight fall to the centre, −100 % at the centre at once.
- **salt**: the number its random draws come from (see [The module menu](../working/module-menu.html)).
- **first echo**: the side of the first echo: left or right, and the next ones alternate; or random, every echo on either side.
- **shape**: how the spread runs: falling ramp (wide first, then in to the centre), rising ramp (from the centre out) or triangle (out and back).
- **multitap inputs**: on, the module has the inputs `velocities`, `pans` and `delays`.
- **step unit**: whether time counts in 1/16 or 1/32 notes.
- **out pitch**: the notes, then their echoes.
- **out gate**: the gates of the notes and the echoes.
- **out velocity**: the velocities, falling along the echoes.
- **out pan**: the pan of each note and echo.

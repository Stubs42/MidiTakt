# Div

A clock divider: of every *n* clock ticks one goes out. The Clock gives 24 ticks to a quarter note, so a **Div of 6** turns them into sixteenth notes, 12 into eighths, 24 into quarters.

## How to use it

Cable a Clock's `clock` (or any events) into `clk` and turn **div**. The first tick after a `reset` goes out, then every *n*th. Cable the Clock's `start` into `reset` to keep the divided beat on the bar.

{{reference}}

## Reference notes
- **in clk**: the ticks to divide.
- **reset**: a rise starts the count again; the next tick goes out.
- **div**: how many ticks make one (1 passes every tick; up to 128).
- **out clk**: every *n*th tick.

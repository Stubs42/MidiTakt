# Math

Calculations on whole numbers, in up to three stages, voice by voice. For numbers that come from other numbers: the cycle of a Random from beats and steps, a pitch plus an interval, a step count times two.

## How to use it

Type numbers into the fields or cable values into the slots of the same names (a cable carries the number itself). Each stage has a button with its formula; a click shows the next.

- **Stage 1**: `a1` with `b1` gives `r1`.
- **Stage 2**: `a2` with `b2` gives `r2`. Without a cable on `a2` it is `r1`, so the stages chain. *off* passes `r1` on.
- **Stage 3**: the same with `a3`, `b3` and `r2`.

The operations are +, −, ×, ÷ (rounded; a division by 0 gives 0), mod, min, max and ^ (power). The later stages also have −, ÷, mod and ^ the other way round. A list on a cable is worked voice by voice. The results are held between 0 and 16383 on the cable; inside the module the next stage gets the unclamped value.

{{reference}}

## Reference notes
- **a1**: the first number of stage 1.
- **b1**: the second number of stage 1.
- **a2**: the first number of stage 2. Not connected: `r1`.
- **b2**: the second number of stage 2.
- **a3**: the first number of stage 3. Not connected: `r2`.
- **b3**: the second number of stage 3.
- **operation**: the formula of stage 1.
- **operation n**: the formula of stage 2 or 3; *off* passes the result before it on.
- **r1**: the result of stage 1.
- **r2**: the result of stage 2.
- **r3**: the result of stage 3.

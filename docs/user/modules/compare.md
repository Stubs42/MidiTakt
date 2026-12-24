# Compare

Compares two numbers **a** and **b** and gives five gates: smaller, smaller or equal, equal, greater or equal, greater. To switch something when a value crosses a line.

## How to use it

Cable values onto the knobs `a` and `b` (a knob's menu connects it): a cable carries the number itself, so a pitch, a Turing lane or a Random compares as it is. Or leave one knob as the line. Each output is high while its comparison holds; cable it into a gate input, a Logic or a button.

{{reference}}

## Reference notes
- **a**: the first number (0 … 16383; a cable carries the number itself).
- **b**: the second number.
- **a<b**: high while a is smaller than b.
- **a<=b**: high while a is smaller than b or equal to it.
- **a==b**: high while a and b are equal.
- **a>=b**: high while a is greater than b or equal to it.
- **a>b**: high while a is greater than b.

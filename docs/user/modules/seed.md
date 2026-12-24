# Seed

Many random values from one seed: each output is worked out from the seed and its own number. The same seed always gives the same values, and they all change together when the seed changes.

## How to use it

Cable a Random's `value` into `seed` and set **outputs** to how many values you need. Each output goes to a module that takes a seed or a value: one Random then steers several things at once, always in the same combination.

You don't need it just to share one seed: every module that draws random values has a **salt** in its menu, so one seed cable can go to many modules and each draws values of its own.

{{reference}}

## Reference notes
- **in seed**: the seed the values are worked out from (a Random's value).
- **outputs**: how many values it gives (1 … 12).
- **salt**: the number that goes into its draws besides the seed (see [The module menu](../working/module-menu.html)); the same salt gives the same values.
- **seed n**: a random value made from the seed and its number (`seed 1` … `seed 12`).

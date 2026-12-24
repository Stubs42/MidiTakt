# Logic

Combines gates: AND, OR, XOR, NAND, NOR or NOT, voice by voice, up to six inputs. For example a lane's gate AND the Clock's running, so it only sounds while the clock runs.

## How to use it

Cable gates into `in 1`, `in 2` (the + slot adds more, up to six) and pick the **operation** with its button. Only connected inputs count. A value is high at 50 % or more. With lists the module works voice by voice; the output has as many voices as the longest input.

{{reference}}

## Reference notes
- **in n**: a gate, or a list of them (`in 1` … `in 6`).
- **operation**: *AND* (all high), *OR* (any high), *XOR* (an odd number high), *NAND* (not all), *NOR* (none) or *NOT* (the first connected input turned round).
- **out**: high where the operation says so.

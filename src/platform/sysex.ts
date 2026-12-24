/** A SysEx signal is one complete wire message, with one unscaled byte per voice. */
export function isSysEx(bytes: readonly number[] | null | undefined): bytes is number[] {
  return Array.isArray(bytes) && bytes.length >= 2 && bytes.length <= 65536
    && bytes[0] === 0xf0 && bytes.at(-1) === 0xf7
    && bytes.every((value, index) => index === 0 || index === bytes.length - 1
      || Number.isInteger(value) && value >= 0 && value <= 0x7f);
}

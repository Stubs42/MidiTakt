/** Numbered slots in display order. The number identifies a slot independently of its position. */
export function numberedSlotIds(m: { inputs: { name: string }[] }, prefix: string): number[] {
  const pattern = new RegExp(`^${prefix} (\\d+)$`);
  return m.inputs.flatMap((slot) => {
    const match = pattern.exec(slot.name);
    return match ? [Number(match[1])] : [];
  });
}

/** The first available positive slot number. */
export function freeSlotId(ids: readonly number[]): number {
  let next = 1;
  while (ids.includes(next)) next++;
  return next;
}

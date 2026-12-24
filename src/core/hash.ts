// The random draw of draw = hash(seed, hashkey, position, voice).
// Pure function of its arguments; no state. The algorithm is part of the specification
// (hash version 1): FNV-1a over the UTF-8 bytes of the hashkey, then a 32-bit mix
// (the murmur3 finalizer) folded over seed, key hash, position and voice.

export const HASH_VERSION = 1;

/**
 * The hash of a key string, kept: a draw asks for the same key again and again (the name of a module, Track after Track),
 * and encoding the string to UTF-8 and walking its bytes was a cost in every draw of every step.
 */
const keyHashes = new Map<string, number>();

export function hashKey(key: string): number {
  const known = keyHashes.get(key);
  if (known !== undefined) return known;
  let h = 0x811c9dc5;
  const bytes = new TextEncoder().encode(key);
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193);
  }
  const hash = h >>> 0;
  // a page that renames a lot must not grow this without end
  if (keyHashes.size >= 512) keyHashes.clear();
  keyHashes.set(key, hash);
  return hash;
}

function fmix32(h: number): number {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

function combine(h: number, v: number): number {
  return fmix32((h ^ fmix32(v >>> 0)) + 0x9e3779b9);
}

/** An unsigned 32-bit draw. position and voice are non-negative integers below 2^32. */
export function draw(seed: number, key: string, position: number, voice: number): number {
  let h = combine(0x2545f491, seed);
  h = combine(h, hashKey(key));
  h = combine(h, position);
  h = combine(h, voice);
  return h >>> 0;
}

/** The position of a random draw in its consumer's loop. */
export function drawPosition(count: number, loopLength: number | undefined, num: number, den: number): number {
  if (loopLength === undefined || num === 0) return count;
  const period = loopLength * num;
  return Math.floor(((count * den) % period) / den);
}

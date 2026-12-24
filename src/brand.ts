// The name of the app ("MidiTakt"): the one place it is written. What the app keeps under its name (file formats, the browser's keys, the
// server's folder) is written with the new name and still read with the old one.

/** The name the user sees. */
export const APP_NAME = "MidiTakt";
/** The name in keys, formats and folders. */
export const APP_KEY = "miditakt";
/** The name before (files and keys of it are still read). */
export const OLD_KEY = "berlin";

/** The format of a file of a kind (`rack`, `strip`, `module-preset` …), as it is written. */
export const fileFormat = (kind: string): string => `${APP_KEY}-${kind}`;

/** Whether a file's format is that kind, under the name or the old one. */
export const isFormat = (format: unknown, kind: string): boolean => format === fileFormat(kind) || format === `${OLD_KEY}-${kind}`;

/** A key of the browser's storage (`miditakt.view`). */
export const storageKey = (name: string): string => `${APP_KEY}.${name}`;

/** What `migrateKeys` needs of a browser storage. */
export interface KeyStore {
  readonly length: number;
  key(i: number): string | null;
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

/** Copy the keys of the old name to the new one where the new one has none (the old keys stay). */
export function migrateKeys(s: KeyStore): void {
  const old: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const k = s.key(i);
    if (k?.startsWith(`${OLD_KEY}.`)) old.push(k);
  }
  for (const k of old) {
    const to = `${APP_KEY}.${k.slice(OLD_KEY.length + 1)}`;
    const v = s.getItem(k);
    if (v !== null && s.getItem(to) === null) s.setItem(to, v);
  }
}

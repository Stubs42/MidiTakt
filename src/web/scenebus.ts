// A message that the scenes of the project changed (edited, undone, loaded, a widget gone): what shows them (the scene panel, the Scenes modules) draws itself again. (Web code.)

const listeners = new Set<() => void>();

/** Listen; the return value stops listening. */
export function onScenesChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Tell everyone who listens. */
export function scenesChanged(): void {
  for (const fn of [...listeners]) fn();
}

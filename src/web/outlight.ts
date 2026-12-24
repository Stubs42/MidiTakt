// A Track's out light by its sent count: with the engine in the server and its Monitor closed a screen is not told the messages that went out, only
// the ones that failed; the light then follows the Track's sent count. A message this screen was told of, sent or failed, lit the light itself (a red one stays red). Pure.

export class OutLight {
  #seen: number | undefined;
  #heard = false;

  /** A message of this Track was heard (sent or failed): it lit the light itself. */
  heard(): void {
    this.#heard = true;
  }

  /** At the display step: whether the light goes on by the count (it moved and no message was heard since the last look). */
  look(count: number): boolean {
    const lit = this.#seen !== undefined && count !== this.#seen && !this.#heard;
    this.#seen = count;
    this.#heard = false;
    return lit;
  }
}

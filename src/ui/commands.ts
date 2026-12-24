// Commands and key bindings (operation without mouse). Every function is a named
// command; menus, buttons, keys and hardware buttons all invoke commands. No DOM here.

export interface Command {
  id: string;
  label: string;
  /** default key bindings, e.g. "Ctrl+z", "Shift+ArrowRight", " " (space) */
  keys: readonly string[];
  /** where the binding applies: "global" or the id of a focused part ("editor", "list", ...) */
  context: string;
  /** it works while an entry field has the focus too (a key the field has no use for, like Ctrl+S: otherwise the browser takes it and saves the page) */
  inFields?: boolean;
  run(): void;
  enabled?(): boolean;
}

export interface KeyLike {
  key: string;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
}

/** Canonical text of a key press: modifiers in the order Ctrl, Alt, Shift, then the key. */
export function keyString(e: KeyLike): string {
  const modified = !!(e.ctrlKey || e.metaKey || e.altKey);
  // a letter with Ctrl or Alt is the letter as Shift makes it: Caps Lock does not change a shortcut
  const k = modified && /^[a-z]$/i.test(e.key) ? (e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()) : e.key;
  const shiftMatters = k.length > 1 || e.ctrlKey || e.altKey;
  return [e.ctrlKey || e.metaKey ? "Ctrl" : "", e.altKey ? "Alt" : "", e.shiftKey && shiftMatters ? "Shift" : "", k]
    .filter((x) => x !== "")
    .join("+");
}

export class Commands {
  private byId = new Map<string, Command>();
  /** user overrides of the default bindings: key -> command id, per context */
  private overrides = new Map<string, string>();

  register(c: Command): void {
    if (this.byId.has(c.id)) throw new Error(`command ${c.id} registered twice`);
    this.byId.set(c.id, c);
  }

  get(id: string): Command | undefined {
    return this.byId.get(id);
  }

  list(): Command[] {
    return [...this.byId.values()];
  }

  isEnabled(id: string): boolean {
    const c = this.byId.get(id);
    return !!c && (c.enabled ? c.enabled() : true);
  }

  /** Run a command by id; false if it does not exist or is disabled. */
  run(id: string): boolean {
    const c = this.byId.get(id);
    if (!c || (c.enabled && !c.enabled())) return false;
    c.run();
    return true;
  }

  /** Rebind a key in a context (the key map is data; the default map is only the starting point). */
  bind(context: string, key: string, id: string): void {
    this.overrides.set(`${context}\u0000${key}`, id);
  }

  /** The command for a key in the focus path (most specific context first), or undefined. In an entry field (`inField`) only the commands marked for fields count. */
  resolve(focus: readonly string[], key: string, inField = false): Command | undefined {
    const found = this.find(focus, key);
    return found && (!inField || found.inFields) ? found : undefined;
  }

  private find(focus: readonly string[], key: string): Command | undefined {
    for (const ctx of [...focus, "global"]) {
      const o = this.overrides.get(`${ctx}\u0000${key}`);
      if (o !== undefined) {
        const c = this.byId.get(o);
        if (c && this.isEnabled(o)) return c;
      }
      for (const c of this.byId.values()) {
        if (c.context === ctx && c.keys.includes(key) && this.isEnabled(c.id)) return c;
      }
    }
    return undefined;
  }

  /** The keys that apply in a focus path, for the status line: [key, label] pairs. */
  hints(focus: readonly string[]): [string, string][] {
    const out: [string, string][] = [];
    for (const ctx of focus) {
      for (const c of this.byId.values()) {
        if (c.context === ctx && c.keys.length > 0 && this.isEnabled(c.id)) out.push([c.keys[0], c.label]);
      }
    }
    return out;
  }

  /** Keys bound twice in one context; the default map must have none. */
  conflicts(): string[] {
    const seen = new Map<string, string>();
    const bad: string[] = [];
    for (const c of this.byId.values()) {
      for (const k of c.keys) {
        const slot = `${c.context}\u0000${k}`;
        const other = seen.get(slot);
        if (other !== undefined) bad.push(`${c.context}: ${k} -> ${other}, ${c.id}`);
        else seen.set(slot, c.id);
      }
    }
    return bad;
  }
}

import type { TriggerDefinition } from './types.js';

// ---------------------------------------------------------------------------
// TriggerRegistry
// ---------------------------------------------------------------------------

export class TriggerRegistry {
  readonly #triggers: ReadonlyMap<string, Readonly<TriggerDefinition>>;

  constructor(triggers: Record<string, TriggerDefinition>) {
    this.#triggers = new Map(Object.entries(triggers));
  }

  /** Return the trigger definition for `name`, or `undefined` if not found. */
  get(name: string): Readonly<TriggerDefinition> | undefined {
    return this.#triggers.get(name);
  }

  /** Check whether a trigger with the given name exists. */
  has(name: string): boolean {
    return this.#triggers.has(name);
  }

  /** Return all registered trigger names. */
  list(): string[] {
    return [...this.#triggers.keys()];
  }

  /**
   * Return all trigger definitions whose name matches `eventName`.
   * Supports exact match and wildcard prefix match (e.g. "issue.*" matches
   * "issue.created", "issue.updated", etc.).
   */
  match(eventName: string): Array<{ name: string; definition: Readonly<TriggerDefinition> }> {
    const results: Array<{ name: string; definition: Readonly<TriggerDefinition> }> = [];

    for (const [name, def] of this.#triggers) {
      if (name === eventName) {
        results.push({ name, definition: def });
      } else if (name.endsWith('.*')) {
        const prefix = name.slice(0, -1); // keep the trailing dot
        if (eventName.startsWith(prefix)) {
          results.push({ name, definition: def });
        }
      }
    }

    return results;
  }
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/** Register a set of trigger definitions and return an immutable TriggerRegistry. */
export function defineTriggers(triggers: Record<string, TriggerDefinition>): TriggerRegistry {
  return new TriggerRegistry(triggers);
}

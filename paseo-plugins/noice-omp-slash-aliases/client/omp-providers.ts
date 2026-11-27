/**
 * Which providers run OMP, as the daemon side reads them from Paseo's config.
 * Loaded once; a provider it doesn't list is asked about again (once per id), so a
 * provider added later is picked up and other providers cost one extra call.
 */
export class OmpProviders {
  readonly #fetch: () => Promise<string[]>;
  #known: ReadonlySet<string> | undefined;
  readonly #rechecked = new Set<string>();
  #loading: Promise<ReadonlySet<string>> | undefined;

  constructor(fetch: () => Promise<string[]>) {
    this.#fetch = fetch;
  }

  #load(): Promise<ReadonlySet<string>> {
    this.#loading ??= this.#fetch()
      .then(ids => {
        this.#known = new Set(ids);
        return this.#known;
      })
      .finally(() => {
        this.#loading = undefined;
      });
    return this.#loading;
  }

  /** For slash commands: waits for the list. */
  async isOmp(provider: string): Promise<boolean> {
    const known = this.#known ?? (await this.#load());
    if (known.has(provider)) return true;
    if (this.#rechecked.has(provider)) return false;
    this.#rechecked.add(provider);
    return (await this.#load()).has(provider);
  }
}

/**
 * Small key-value storage. Writes that depend on what was read go through `update`, which only
 * saves when nobody else changed the record in between, so two bids at once cannot lose one.
 */
export abstract class Store {
  /** False when this server has nowhere lasting to keep data. */
  abstract readonly ready: boolean;
  protected abstract read(key: string): Promise<string | null>;
  protected abstract write(key: string, value: string, ttl: number): Promise<void>;
  /** Save only if the key still holds `expected`; null means it must not exist. */
  protected abstract swap(key: string, expected: string | null, value: string, ttl: number): Promise<boolean>;
  protected abstract readMany(keys: string[]): Promise<(string | null)[]>;
  protected abstract indexAdd(index: string, id: string, score: number): Promise<void>;
  protected abstract indexNewest(index: string, count: number): Promise<string[]>;
  protected abstract indexDrop(index: string, ids: string[]): Promise<void>;
  abstract remove(key: string): Promise<void>;
  /** Add one to a counter that clears itself, and return it. */
  abstract count(key: string, ttl: number): Promise<number>;

  async get<T>(key: string): Promise<T | null> {
    const raw = await this.read(key);
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  /** Save if the key is free. Returns what the key holds afterwards. */
  async claim(key: string, value: string, ttl: number): Promise<string> {
    if (await this.swap(key, null, JSON.stringify(value), ttl)) return value;
    return (await this.get<string>(key)) ?? value;
  }

  /** Replace a claim, if it is still the one we saw. */
  reclaim(key: string, seen: string, value: string, ttl: number): Promise<boolean> {
    return this.swap(key, JSON.stringify(seen), JSON.stringify(value), ttl);
  }

  /** Add a record to a list. */
  async add(list: string, id: string, value: unknown, ttl: number): Promise<void> {
    await this.write(`${list}:${id}`, JSON.stringify(value), ttl);
    await this.indexAdd(list, id, Date.now());
  }

  async newest<T>(list: string, count: number): Promise<T[]> {
    const ids = await this.indexNewest(list, count);
    if (!ids.length) return [];
    const rows = await this.readMany(ids.map((id) => `${list}:${id}`));
    const gone = ids.filter((_, i) => rows[i] === null);
    if (gone.length) await this.indexDrop(list, gone);
    return rows.flatMap((raw) => (raw === null ? [] : [JSON.parse(raw) as T]));
  }

  async getMany<T>(keys: string[]): Promise<(T | null)[]> {
    if (!keys.length) return [];
    return (await this.readMany(keys)).map((raw) => (raw === null ? null : (JSON.parse(raw) as T)));
  }

  /** Like `update`, but starts from `start()` when there is no record yet. */
  async upsert<T>(key: string, ttl: number, start: () => T, change: (value: T) => T): Promise<T> {
    for (let i = 0; i < 12; i++) {
      const raw = await this.read(key);
      const next = change(raw === null ? start() : (JSON.parse(raw) as T));
      if (await this.swap(key, raw, JSON.stringify(next), ttl)) return next;
      await new Promise((done) => setTimeout(done, Math.random() * 25 * (i + 1)));
    }
    throw new Error("too busy");
  }

  /** Add a record to a list only if its key is free. False: it was already there. */
  async addOnce(list: string, id: string, value: unknown, ttl: number): Promise<boolean> {
    if (!(await this.swap(`${list}:${id}`, null, JSON.stringify(value), ttl))) return false;
    await this.indexAdd(list, id, Date.now());
    return true;
  }

  /** Change a record. `change` may run more than once and may throw to refuse. Null: no such record. */
  async update<T>(key: string, ttl: number | ((value: T) => number), change: (value: T) => T): Promise<T | null> {
    for (let i = 0; i < 12; i++) {
      const raw = await this.read(key);
      if (raw === null) return null;
      const next = change(JSON.parse(raw) as T);
      if (await this.swap(key, raw, JSON.stringify(next), typeof ttl === "number" ? ttl : ttl(next))) return next;
      await new Promise((done) => setTimeout(done, Math.random() * 25 * (i + 1)));
    }
    throw new Error("too busy");
  }
}

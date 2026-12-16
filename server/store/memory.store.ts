import { Store } from "./store.js";

/** For local development and tests. Everything is forgotten when the server stops. */
export class MemoryStore extends Store {
  private readonly data = new Map<string, { value: string; until: number }>();
  private readonly lists = new Map<string, Map<string, number>>();

  constructor(readonly ready = true) { super(); }

  private peek(key: string): string | null {
    const hit = this.data.get(key);
    if (hit && hit.until > Date.now()) return hit.value;
    this.data.delete(key);
    return null;
  }
  protected async read(key: string) { return this.peek(key); }
  protected async readMany(keys: string[]) { return keys.map((k) => this.peek(k)); }
  protected async write(key: string, value: string, ttl: number) {
    this.data.set(key, { value, until: Date.now() + ttl * 1000 });
  }
  protected async swap(key: string, expected: string | null, value: string, ttl: number) {
    if (this.peek(key) !== expected) return false;
    this.data.set(key, { value, until: Date.now() + ttl * 1000 });
    return true;
  }
  protected async indexAdd(index: string, id: string, score: number) {
    if (!this.lists.has(index)) this.lists.set(index, new Map());
    this.lists.get(index)!.set(id, score);
  }
  protected async indexNewest(index: string, count: number) {
    return [...(this.lists.get(index) ?? [])].reverse().sort((a, b) => b[1] - a[1]).slice(0, count).map(([id]) => id);
  }
  protected async indexDrop(index: string, ids: string[]) { ids.forEach((id) => this.lists.get(index)?.delete(id)); }
  async remove(key: string) { this.data.delete(key); }
  async count(key: string, ttl: number) {
    const next = Number(this.peek(key) ?? 0) + 1;
    this.data.set(key, { value: String(next), until: this.data.get(key)?.until ?? Date.now() + ttl * 1000 });
    return next;
  }
}

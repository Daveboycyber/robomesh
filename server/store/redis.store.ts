import { ApiError } from "../common/api-error.js";
import { Store } from "./store.js";

const PREFIX = "robomesh:";
const TIMEOUT_MS = 5000;
const SWAP = `local now = redis.call('GET', KEYS[1])
if (ARGV[1] == '0' and not now) or (ARGV[1] == '1' and now == ARGV[2]) then
  redis.call('SET', KEYS[1], ARGV[3], 'EX', ARGV[4])
  return 1
end
return 0`;
const COUNT = `local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n`;

/** Redis over HTTPS, as offered by Upstash and by Vercel's storage integrations. */
export class RedisStore extends Store {
  readonly ready = true;
  constructor(private readonly url: string, private readonly token: string) { super(); }

  private async run<T>(...command: (string | number)[]): Promise<T> {
    try {
      const response = await fetch(this.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${this.token}`, "Content-Type": "application/json" },
        body: JSON.stringify(command), redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const data = (await response.json()) as { result?: T; error?: string };
      if (response.ok && !data.error) return data.result as T;
    } catch { /* reported below, without details */ }
    throw new ApiError("The shared mesh is not answering right now.", "unreachable", true);
  }

  protected read(key: string) { return this.run<string | null>("GET", PREFIX + key); }
  protected readMany(keys: string[]) { return this.run<(string | null)[]>("MGET", ...keys.map((k) => PREFIX + k)); }
  protected async write(key: string, value: string, ttl: number) { await this.run("SET", PREFIX + key, value, "EX", ttl); }
  protected async swap(key: string, expected: string | null, value: string, ttl: number) {
    return (await this.run<number>("EVAL", SWAP, 1, PREFIX + key, expected === null ? "0" : "1", expected ?? "", value, ttl)) === 1;
  }
  protected async indexAdd(index: string, id: string, score: number) { await this.run("ZADD", `${PREFIX}list:${index}`, score, id); }
  protected indexNewest(index: string, count: number) { return this.run<string[]>("ZRANGE", `${PREFIX}list:${index}`, 0, count - 1, "REV"); }
  protected async indexDrop(index: string, ids: string[]) { await this.run("ZREM", `${PREFIX}list:${index}`, ...ids); }
  async remove(key: string) { await this.run("DEL", PREFIX + key); }
  count(key: string, ttl: number) { return this.run<number>("EVAL", COUNT, 1, PREFIX + key, ttl); }
}

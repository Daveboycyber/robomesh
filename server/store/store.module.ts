import { Module } from "@nestjs/common";
import { MemoryStore } from "./memory.store.js";
import { RedisStore } from "./redis.store.js";
import { Store } from "./store.js";

function openStore(): Store {
  const env = process.env;
  const url = (env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL)?.trim();
  const token = (env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN)?.trim();
  if (url && token) return new RedisStore(url, token);
  // On Vercel each copy of the server has its own memory, so without a database nothing is shared.
  return new MemoryStore(!env.VERCEL);
}

@Module({ providers: [{ provide: Store, useFactory: openStore }], exports: [Store] })
export class StoreModule {}

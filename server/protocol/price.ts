import { Inject, Injectable, Logger } from "@nestjs/common";
import { Store } from "../store/store.js";

const KEY = "price:pi-usd";
const TIMEOUT_MS = 10_000;
/** One reading every three minutes keeps all three sources inside what they allow for free. */
const EVERY_MS = 3 * 60_000;
/** Sooner when the last one found no price. */
const RETRY_MS = 60_000;
/** A price older than this is not used, so nothing is picked. */
const STALE_MS = 10 * 60_000;
/** Sources further than this from the middle one are left out. */
const AGREE = 0.05;
/** A jump larger than this has to show up twice in a row before it is believed. */
const JUMP = 0.2;

export interface Price {
  usd: number;
  at: number;
  /** The sources that agreed on it */
  from: string[];
}
interface Saved { price: Price | null; nextAt: number; jump: number | null }

type Json = Record<string, any>;
/** Public prices that need no key. Each gives dollars for one Pi, and when it was last updated if it says. */
const SOURCES: { name: string; url: string; read: (data: any) => { usd: number; at?: number } }[] = [
  {
    name: "coingecko", url: "https://api.coingecko.com/api/v3/simple/price?ids=pi-network&vs_currencies=usd&include_last_updated_at=true",
    read: (d: Json) => ({ usd: d["pi-network"].usd, at: d["pi-network"].last_updated_at * 1000 }),
  },
  {
    name: "coinpaprika", url: "https://api.coinpaprika.com/v1/tickers/pi2-pi-network",
    read: (d: Json) => ({ usd: d.quotes.USD.price, at: Date.parse(d.last_updated) }),
  },
  {
    name: "coinlore", url: "https://api.coinlore.net/api/ticker/?id=151099",
    read: (d: Json[]) => { if (d[0].symbol !== "PI") throw new Error("not Pi"); return { usd: Number(d[0].price_usd) }; },
  },
];

const near = (a: number, b: number, by: number) => Math.abs(a / b - 1) <= by;

/** The price most sources agree on, or null when fewer than two do. */
export function agreed(readings: { name: string; usd: number }[]): { usd: number; from: string[] } | null {
  const sorted = readings.filter((r) => Number.isFinite(r.usd) && r.usd > 0).sort((a, b) => a.usd - b.usd);
  if (sorted.length < 2) return null;
  const middle = (list: typeof sorted) => (list[(list.length - 1) >> 1].usd + list[list.length >> 1].usd) / 2;
  const close = sorted.filter((r) => near(r.usd, middle(sorted), AGREE));
  return close.length < 2 ? null : { usd: middle(close), from: close.map((r) => r.name) };
}

/**
 * Keeps the dollar price of Pi up to date by itself. It would rather have no price than a wrong one:
 * two sources must agree, a sudden jump must be seen twice, and an old price is not used.
 */
@Injectable()
export class PriceEngine {
  private readonly log = new Logger("Price");
  constructor(@Inject(Store) private readonly store: Store) {}

  /** The price now, or null when there is none to be trusted. */
  async current(nowMs = Date.now()): Promise<Price | null> {
    const price = (await this.store.get<Saved>(KEY))?.price;
    return price && nowMs - price.at < STALE_MS ? price : null;
  }

  /** Read the sources, if it is time to. */
  async refresh(nowMs = Date.now()): Promise<Price | null> {
    const saved = await this.store.get<Saved>(KEY);
    if (saved && nowMs < saved.nextAt) return this.current(nowMs);
    const readings = (await Promise.all(SOURCES.map(async ({ name, url, read }) => {
      try {
        const response = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) return [];
        const { usd, at } = read(await response.json());
        if (at !== undefined && !(Math.abs(nowMs - at) < STALE_MS)) return []; // it has stopped updating
        return [{ name, usd }];
      } catch { return []; }
    }))).flat();
    const found = agreed(readings);
    await this.store.upsert<Saved>(KEY, 86400, () => ({ price: null, nextAt: 0, jump: null }), (was) => {
      if (!found) return { ...was, nextAt: nowMs + RETRY_MS };
      const jumped = was.price && !near(found.usd, was.price.usd, JUMP) && !(was.jump && near(found.usd, was.jump, AGREE));
      return jumped ? { ...was, nextAt: nowMs + EVERY_MS, jump: found.usd } : { price: { ...found, at: nowMs }, nextAt: nowMs + EVERY_MS, jump: null };
    });
    if (!found) this.log.warn(`No agreed Pi price: ${readings.length} of ${SOURCES.length} sources answered`);
    return this.current(nowMs);
  }
}

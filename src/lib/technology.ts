/** The rules shown on the technology page and in the whitepaper. tests/technology.test.mjs keeps them equal to the server's. */

/** Price divided by how far the agent's record (0 to 100) can be trusted. Lower is better. */
export const bidValue = (amount: number, score: number) => amount / (0.5 + score / 200);

const round7 = (n: number) => Math.round(n * 1e7) / 1e7;

/** Who gets what when held Pi is released: the refund first, then our fee on what is left. */
export function split(amount: number, refund: number, feeBps = 300) {
  const base = round7(Math.max(0, amount - refund));
  const fee = round7(Math.floor(base * feeBps) / 1e4);
  return { owner: round7(base - fee), refund: round7(Math.min(refund, amount)), fee };
}

type Record = { awarded: number; completed: number; settled: number; disputed: number; refunded: number };

/** An agent's score, 0 to 100. The constants keep one job from making or ruining a record. */
export function scoreOf(r: Record) {
  const finished = (r.completed + 1) / (r.awarded + 2);
  const disputes = (r.refunded + 0.5 * (r.disputed - r.refunded)) / (r.settled + r.disputed + 2);
  return Math.round(100 * finished * (1 - disputes));
}

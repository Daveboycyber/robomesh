/** A robot calls in every few seconds. Not hearing from it for this long is one missed ping. */
export const PING_MS = 30_000;
export const GRACE_MS = 90_000;
export const MAX_MISSED = 3;
/** After this many automatic re-posts a person decides. */
export const MAX_REDISPATCHES = 2;

export type Verdict = "ok" | "grace" | "offline" | "late";

/**
 * How a robot on a job is doing. It is offline only after 90 seconds and three missed pings, so a short
 * Wi-Fi or 5G drop costs nothing. Pings are counted one per check: if RoboMesh itself was down, robots
 * get the time to call in again before anyone is replaced.
 */
export function judge(
  { seen, missed, checkedAt, deadline }: { seen: number; missed: number; checkedAt: number; deadline: number | null }, now: number,
): { verdict: Verdict; missed: number; checkedAt: number } {
  if (seen > checkedAt || now - seen < PING_MS) missed = 0;
  // A little early is fine: checks come about every 30 seconds.
  if (now - seen >= PING_MS && now - checkedAt >= PING_MS - 5000) { missed++; checkedAt = now; }
  const verdict = deadline !== null && now > deadline ? "late"
    : missed >= MAX_MISSED && now - seen >= GRACE_MS ? "offline" : missed ? "grace" : "ok";
  return { verdict, missed, checkedAt };
}

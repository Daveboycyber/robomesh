const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [["day", 86_400_000], ["hour", 3_600_000], ["minute", 60_000]];

/** "5 minutes ago", or "5m ago" where there is little room */
export function ago(at: number, now = Date.now(), style: "long" | "narrow" = "long"): string {
  for (const [unit, ms] of UNITS) {
    if (now - at >= ms) return new Intl.RelativeTimeFormat("en", { numeric: "auto", style }).format(-Math.floor((now - at) / ms), unit);
  }
  return "just now";
}

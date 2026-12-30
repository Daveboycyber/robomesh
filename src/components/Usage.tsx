import { promised, spent, startOfDay, type Settings } from "@/lib/settings";
import { link } from "@/lib/route";
import type { Agent, LedgerEntry, Task } from "@/types";

const DAY = 86_400_000;
const pi = (n: number) => `${n.toFixed(2)} Pi`;

/** What this operator has promised and paid, against their own limits. */
export function Usage({ tasks, ledger, agents, settings }: { tasks: Task[]; ledger: LedgerEntry[]; agents: Agent[]; settings: Settings }) {
  const today = promised(tasks, startOfDay()), { perDay } = settings;
  const month = spent(ledger, Date.now() - 30 * DAY);
  const given = tasks.filter((t) => t.awardedTo && t.status !== "cancelled");
  const over = given.filter((t) => t.status === "settled").length;
  const robots = [...new Set(given.map((t) => t.awardedTo!))].map((id) => {
    const its = given.filter((t) => t.awardedTo === id);
    return { id, name: agents.find((a) => a.id === id)?.name ?? "A robot that left", jobs: its.length, total: its.reduce((n, t) => n + t.amount, 0) };
  }).sort((a, b) => b.total - a.total);
  return (
    <>
      <div className="body-pad">
        <div className="today">
          <p><span>Given out today</span><strong>{pi(today)}</strong></p>
          {perDay !== null ? (
            <>
              <meter min={0} max={perDay} value={Math.min(today, perDay)} aria-label="Today against your daily limit" />
              <p className="hint">{pi(Math.max(0, perDay - today))} left of your {pi(perDay)} a day. <a href={link("settings")}>Change it</a></p>
            </>
          ) : <p className="hint">You have no daily limit. <a href={link("settings")}>Set one</a></p>}
        </div>
        <dl className="figures">
          <div><dt>Paid, last 30 days</dt><dd>{pi(month.real)}</dd></div>
          <div><dt>Practice, last 30 days</dt><dd>{pi(month.practice)}</dd></div>
          <div><dt>Jobs given out</dt><dd>{given.length}</dd></div>
          <div><dt>Finished and paid</dt><dd>{over}</dd></div>
        </dl>
      </div>
      {robots.length ? (
        <table>
          <thead><tr><th>Robot</th><th className="num">Jobs</th><th className="num">Given</th></tr></thead>
          <tbody>
            {robots.map((r) => <tr key={r.id}><td className="main"><div><a href={link("robots", r.id)}>{r.name}</a></div></td><td className="num">{r.jobs}</td><td className="num">{pi(r.total)}</td></tr>)}
          </tbody>
        </table>
      ) : null}
      <p className="foot">Counted from the jobs in this browser. Practice jobs move no Pi, but they count towards your limits so that you can try them.</p>
    </>
  );
}

import { FormEvent, useCallback, useEffect, useState } from "react";
import { request } from "@/lib/settle";
import type { Operator } from "@/types";

type Owned = {
  ok: true;
  agents: { id: string; makerVerified: boolean; reputation: { score: number | null; jobs: number; earned: number } }[];
  payouts: { id: string; amount: number; state: string; memo: string; txid: string | null; note: string | null }[];
};

const STATE: Record<string, string> = {
  queued: "Due", "waiting-owner": "Due", sending: "Sending", sent: "Paid", failed: "Held up", kept: "Not owed",
};

/**
 * For a robot's owner: claim it with the code the agent printed, so its pay comes to your Pi
 * wallet, then see what it has earned.
 */
export function ClaimAgent({ operator, onSignIn, busy }: { operator: Operator | null; onSignIn: () => void; busy: boolean }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [owned, setOwned] = useState<Owned | null>(null);

  const load = useCallback(async () => {
    if (!operator) return;
    const result = await request<Owned>("/api/owners/me", undefined, 10000, operator.accessToken);
    if (result.ok) setOwned(result);
  }, [operator]);
  useEffect(() => { void load(); }, [load]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!operator) return;
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(clean)) return setError("The code looks like ABCD-EF23.");
    const result = await request<{ ok: true; agentId: string }>("/api/owners/claim", { code: clean }, 10000, operator.accessToken);
    if (!result.ok) return setError(result.error);
    setCode("");
    void load();
  }

  return (
    <section className="claim">
      <h3>Get paid for your robot</h3>
      <p className="hint">
        Your agent asks RoboMesh for a claim code (POST /api/agents/me/claim) and prints it. Enter it here,
        signed in with Pi, and what it earns comes to your Pi wallet, less the RoboMesh fee.
      </p>
      {operator ? (
        <form className="counter" onSubmit={submit} noValidate>
          <label className="field">
            Claim code
            <input value={code} maxLength={9} autoCapitalize="characters" placeholder="ABCD-EF23" aria-invalid={!!error}
              onChange={(e) => { setCode(e.target.value); setError(""); }} />
          </label>
          <button type="submit" className="btn primary">Claim</button>
          <p className="field-error" role="alert">{error}</p>
        </form>
      ) : (
        <button type="button" className="btn primary" disabled={busy} onClick={onSignIn}>Sign in with Pi to claim</button>
      )}
      {owned?.agents.length ? (
        <ul className="log">
          {owned.agents.map((a) => (
            <li key={a.id}>
              <span>{a.id}</span>
              {a.reputation.score == null ? "New" : `${a.reputation.score} / 100`}, {a.reputation.jobs} paid jobs, {+a.reputation.earned.toFixed(7)} Pi earned
            </li>
          ))}
          {owned.payouts.map((p) => (
            <li key={p.id}>
              <span>{STATE[p.state] ?? p.state}</span>
              {+p.amount.toFixed(7)} Pi, {p.memo.replace(/^RoboMesh payout: /, "")}{p.note ? `. ${p.note}` : ""}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

type Failure = { ok: false; error: string; code?: string; retry?: boolean };
type SettlementLock = { ok: true; intentId: string; issuedAt: number; amount: number; memo: string; proof: string; taskId?: string };
type SettlementResult = { ok: true; fulfilled?: boolean; already?: boolean; txid?: string | null } | Failure;

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Every call ends in a result, never an exception and never an endless wait. */
export async function request<T extends { ok: true }>(path: string, body?: unknown, timeoutMs = 35000, accessToken?: string): Promise<T | Failure> {
  if (!navigator.onLine) return { ok: false, code: "offline", retry: true, error: "You are offline." };
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: abort.signal,
    });
    const data = (await response.json().catch(() => null)) as T | Failure | null;
    if (abort.signal.aborted) throw new Error("timeout");
    if (data && typeof data === "object" && "ok" in data) return data;
    return response.status >= 500
      ? { ok: false, code: "unreachable", retry: true, error: "The payment service is having trouble." }
      : { ok: false, code: "unavailable", error: "The payment service is not available here." };
  } catch {
    return abort.signal.aborted
      ? { ok: false, code: "timeout", retry: true, error: "The payment service took too long to answer." }
      : { ok: false, code: "network", retry: true, error: "Could not reach the payment service." };
  } finally {
    clearTimeout(timer);
  }
}

/** Repeat a call that failed for a passing reason: three tries in all. */
export async function withRetry<T extends { ok: true }>(call: () => Promise<T | Failure>): Promise<T | Failure> {
  let result = await call();
  for (const pause of [1000, 3000]) {
    if (result.ok || !result.retry) return result;
    await wait(pause);
    result = await call();
  }
  return result;
}

/** Whether RoboMesh can pick robots, within which dollar limits, and at what Pi price. */
export interface AutoPick { ready: boolean; limits: { maxPerTaskUsd: number; maxPerHourUsd: number; maxPerRobotDayUsd: number }; price: { usd: number; at: number; from: string[] } | null }

export const checkReadiness = () =>
  request<{ ok: true; apiKeyConfigured: boolean; sharedMesh?: boolean; encryptedRooms?: boolean; paymentsLive?: boolean; autoPick?: AutoPick }>("/api/readiness", undefined, 8000);

export const lockSettlement = (input: { title: string; amount: number; awardedAgent: string; task?: { id: string; key: string } }, accessToken: string) =>
  request<SettlementLock>("/api/settlement", input, 15000, accessToken);

export const approvePayment = (paymentId: string) => request<SettlementResult & { ok: true }>("/api/approve", { paymentId });
export const completePayment = (paymentId: string, txid: string) =>
  request<SettlementResult & { ok: true }>("/api/complete", { paymentId, txid });
export const resumePayment = (paymentId: string, txid?: string) =>
  request<SettlementResult & { ok: true }>("/api/resume", { paymentId, txid });
export const cancelPayment = (paymentId: string) => request<{ ok: true }>("/api/cancel", { paymentId });

import { useCallback, useEffect, useRef, useState } from "react";
import type { Operator, Task } from "@/types";
import { signInWithPi, type IncompletePayment, type SignIn } from "./pi";
import { approvePayment, cancelPayment, completePayment, lockSettlement, resumePayment, withRetry } from "./settle";
import { loadPayment, savePayment } from "./storage";

/**
 * One payment at a time, from sign-in to ledger.
 *
 * The rule behind every branch: before Pi gives us a payment id nobody can have been charged, so
 * we may simply stop. After that we may only stop once Pi says the payment is completed or
 * cancelled. Until then the payment is "stuck": kept, saved across refreshes, and checked again.
 */
export type Stage = "signin" | "locking" | "opening" | "approving" | "wallet" | "confirming" | "checking" | "stuck";

export type Payment = {
  taskId: string; title: string; requester: string; agent: string;
  intentId: string; amount: number;
  paymentId?: string; txid?: string;
  stage: Stage; since: number; note?: string;
};

type Options = {
  operator: Operator | null;
  onOperator: (operator: Operator) => void;
  onSettled: (payment: Payment) => void;
  onRecovered: (payment: IncompletePayment) => void;
  /** The shared mesh no longer has this task */
  onGone: (taskId: string) => void;
};

const SENT = "Your Pi was sent. Do not pay again.";

export function useSettlement({ operator, onOperator, onSettled, onRecovered, onGone }: Options) {
  const [payment, setPayment] = useState<Payment | null>(() => {
    const saved = loadPayment();
    return saved && { ...saved, stage: "stuck", note: "This payment was interrupted." };
  });
  const [failures, setFailures] = useState<Record<string, { text: string; browser?: boolean }>>({});
  const current = useRef(payment);
  const attempt = useRef(0);
  const handlers = useRef({ onSettled, onRecovered, onGone, onOperator, operator });
  handlers.current = { onSettled, onRecovered, onGone, onOperator, operator };

  const set = useCallback((next: Payment | null) => {
    current.current = next;
    savePayment(next?.paymentId ? next : null);
    setPayment(next);
  }, []);
  const patch = useCallback((change: Partial<Payment>) => {
    if (current.current) set({ ...current.current, note: undefined, since: Date.now(), ...change });
  }, [set]);

  const fail = useCallback((text: string, browser = false) => {
    const p = current.current;
    if (!p) return;
    attempt.current++;
    set(null);
    setFailures((f) => ({ ...f, [p.taskId]: { text, browser } }));
  }, [set]);

  const succeed = useCallback((id: string, txid?: string | null) => {
    const p = current.current;
    if (!p || p.paymentId !== id) return;
    attempt.current++;
    set(null);
    handlers.current.onSettled({ ...p, txid: txid ?? p.txid });
  }, [set]);

  const stuck = useCallback((id: string, text: string) => {
    const p = current.current;
    if (p?.paymentId === id) patch({ stage: "stuck", note: p.txid ? `${text} ${SENT}` : text });
  }, [patch]);

  /** Ask the server where a payment stands and act on the answer. */
  const check = useCallback(async () => {
    const p = current.current;
    if (!p?.paymentId || p.stage === "checking" || p.stage === "confirming") return;
    const id = p.paymentId;
    patch({ stage: "checking" });
    const result = await withRetry(() => resumePayment(id, current.current?.txid));
    if (current.current?.paymentId !== id) return;
    if (result.ok && result.fulfilled) succeed(id, result.txid);
    else if (result.ok) stuck(id, "Pi has not received a payment for this yet. Finish it in your Pi wallet, or cancel it.");
    else if (result.code === "cancelled") fail("The payment was cancelled. Nothing was charged.");
    else stuck(id, `${result.error} We could not check this payment.`);
  }, [patch, succeed, stuck, fail]);

  const confirm = useCallback(async (id: string, txid: string) => {
    patch({ stage: "confirming", txid });
    const result = await withRetry(() => completePayment(id, txid));
    if (result.ok) succeed(id, result.txid);
    else stuck(id, `${result.error} The payment is not confirmed yet.`);
  }, [patch, succeed, stuck]);

  /** Sign in, then clear up any payment Pi says was left unfinished. Pi blocks new ones until then. */
  const signIn = useCallback(async (): Promise<SignIn> => {
    const result = await signInWithPi();
    if (!result.ok) return result;
    const old = result.incomplete;
    if (old) {
      const txid = old.transaction?.txid;
      if (current.current?.paymentId === old.identifier) {
        if (txid) patch({ txid, stage: "stuck" });
        await check();
      } else {
        const resumed = await withRetry(() => resumePayment(old.identifier, txid));
        if (resumed.ok && resumed.fulfilled) handlers.current.onRecovered({ ...old, transaction: { txid: resumed.txid ?? txid } });
        else {
          const cleared = resumed.ok ? await withRetry(() => cancelPayment(old.identifier)) : resumed;
          if (!cleared.ok && cleared.code !== "cancelled") {
            return { ok: false, reason: "failed", error: "An earlier Pi payment is still unfinished and could not be checked. Try again in a moment." };
          }
        }
      }
    }
    handlers.current.onOperator(result.operator);
    return result;
  }, [check, patch]);

  const start = useCallback(async (task: Task, agent: string) => {
    if (current.current || task.status !== "verified") return;
    const mine = ++attempt.current;
    const live = () => attempt.current === mine;
    setFailures(({ [task.id]: _, ...rest }) => rest);
    set({
      taskId: task.id, title: task.title, requester: task.requester, agent,
      intentId: "", amount: task.amount, stage: "signin", since: Date.now(),
    });

    let who = handlers.current.operator;
    let shared = task.shared;
    const lockFor = async (renew: boolean) => {
      if (!who || renew) {
        patch({ stage: "signin" });
        const result = await signIn();
        if (!live()) return null;
        if (!result.ok) { fail(result.error, result.reason === "browser"); return null; }
        who = result.operator;
      }
      const token = who.accessToken;
      patch({ stage: "locking" });
      const result = await withRetry(() => lockSettlement({ title: task.title, amount: task.amount, awardedAgent: agent, task: shared }, token));
      return live() ? result : null;
    };
    let lock = await lockFor(false);
    // The Pi sign-in can expire while the page stays open: renew it once.
    if (lock && !lock.ok && lock.code === "signin") lock = await lockFor(true);
    if (lock && !lock.ok && lock.code === "gone") {
      shared = undefined;
      handlers.current.onGone(task.id);
      lock = await lockFor(false);
    }
    if (!lock) return;
    if (!lock.ok) return fail(`${lock.error} Nothing was charged.`);
    if (!window.Pi?.createPayment) return fail("Pi payments only work inside Pi Browser. Nothing was charged.", true);

    patch({ stage: "opening", intentId: lock.intentId, amount: lock.amount });
    try {
      window.Pi.createPayment(
        { amount: lock.amount, memo: lock.memo, metadata: { intentId: lock.intentId, issuedAt: lock.issuedAt, proof: lock.proof, ...(lock.taskId ? { taskId: lock.taskId } : {}) } },
        {
          onReadyForServerApproval: async (id) => {
            // Given up on already: leave it unapproved, so it cannot be paid.
            if (!live() || (current.current?.paymentId && current.current.paymentId !== id)) return;
            patch({ stage: "approving", paymentId: id });
            const result = await withRetry(() => approvePayment(id));
            if (!live() || current.current?.stage !== "approving") return;
            if (result.ok) patch({ stage: "wallet" });
            else if (result.code === "cancelled") fail("The payment was cancelled. Nothing was charged.");
            else stuck(id, `${result.error} The payment could not be approved.`);
          },
          onReadyForServerCompletion: (id, txid) => {
            // Pi has been sent. Finish it even if the screen has moved on.
            if (current.current?.paymentId === id) void confirm(id, txid);
            else void withRetry(() => completePayment(id, txid));
          },
          onCancel: () => {
            if (live() && !current.current?.txid) fail("You cancelled the payment. Nothing was charged.");
          },
          onError: (error) => {
            console.warn("Pi payment error", error);
            const p = current.current;
            if (!live() || !p || p.stage === "confirming" || p.stage === "checking") return;
            if (p.paymentId) void check();
            else fail("Pi could not open the payment. Nothing was charged.");
          },
        }
      );
    } catch (error) {
      console.warn("createPayment failed", error);
      if (live()) fail("Pi could not open the payment. Nothing was charged.");
    }
  }, [set, patch, fail, stuck, confirm, check, signIn]);

  /** Stop before Pi has given us a payment, or cancel one that has not been sent. */
  const stop = useCallback(async () => {
    const p = current.current;
    if (!p || p.txid) return;
    if (!p.paymentId) return fail("You stopped before paying. Nothing was charged.");
    const id = p.paymentId;
    patch({ stage: "checking" });
    const result = await withRetry(() => cancelPayment(id));
    if (current.current?.paymentId !== id) return;
    if (result.ok || result.code === "cancelled") return fail("The payment was cancelled. Nothing was charged.");
    patch({ stage: "stuck" });
    if (result.code === "paid") void check();
    else stuck(id, `${result.error} The payment could not be cancelled.`);
  }, [fail, patch, stuck, check]);

  // Pick up an interrupted payment when the page opens and whenever the connection returns.
  useEffect(() => {
    const recheck = () => { if (current.current?.stage === "stuck") void check(); };
    recheck();
    window.addEventListener("online", recheck);
    return () => window.removeEventListener("online", recheck);
  }, [check]);

  return { payment, failures, start, check, stop, signIn };
}

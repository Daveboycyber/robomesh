import { useEffect, useState } from "react";
import { PI_BROWSER_URL, SANDBOX } from "@/lib/pi";
import type { Payment, Stage } from "@/lib/useSettlement";

const TEXT: Record<Exclude<Stage, "stuck">, string> = {
  signin: "Waiting for your Pi sign-in",
  locking: "Locking the amount",
  opening: "Opening the Pi payment",
  approving: "Checking the payment with Pi",
  wallet: "You authorize this in your Pi wallet",
  confirming: "Pi sent. Confirming it now",
  checking: "Asking Pi about this payment",
};
const SLOW_MS: Partial<Record<Stage, number>> = { wallet: 45000, confirming: 20000 };

interface Props {
  payment: Payment;
  onCheck: () => void;
  onStop: () => void;
}

export function PaymentPanel({ payment, onCheck, onStop }: Props) {
  const { stage, since, txid, paymentId } = payment;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    const timer = setTimeout(() => setSlow(true), Math.max(0, since + (SLOW_MS[stage] ?? 12000) - Date.now()));
    return () => clearTimeout(timer);
  }, [stage, since]);

  const stuck = stage === "stuck";
  const canStop = !txid && (stuck || (slow && ["opening", "wallet", "signin"].includes(stage)));
  return (
    <div className={`pay${stuck ? " stuck" : ""}`} role="status">
      <Live />
      <p>
        <strong>{stuck ? `Payment of ${payment.amount.toFixed(2)} Pi is not finished` : `${TEXT[stage]}…`}</strong>
        {stuck ? <span>{payment.note}</span> : slow ? (
          <span>
            This is taking longer than usual.
            {txid ? " Your Pi was sent, so do not pay again." : paymentId ? "" : " Nothing has been charged."}
          </span>
        ) : null}
      </p>
      {stuck || (slow && stage === "wallet") || canStop ? (
        <div className="task-actions">
          {stuck || (slow && stage === "wallet") ? (
            <button type="button" className="btn small" onClick={onCheck}>Check payment</button>
          ) : null}
          {canStop ? (
            <button type="button" className="btn small plain" onClick={onStop}>{paymentId ? "Cancel payment" : "Stop waiting"}</button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** What went wrong last time, and the way forward. */
export function PaymentFailure({ text, browser }: { text: string; browser?: boolean }) {
  return (
    <div className="pay stuck" role="alert">
      <p><span>{text}</span></p>
      {browser ? <OpenInPi /> : null}
    </div>
  );
}

export function OpenInPi() {
  const [copied, setCopied] = useState<boolean | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(PI_BROWSER_URL);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="open-in-pi">
      <button type="button" className="btn small" onClick={copy}>{copied ? "Link copied" : "Copy link for Pi Browser"}</button>
      {copied === false ? <code>{PI_BROWSER_URL}</code> : null}
    </div>
  );
}

/** For anything that looks like a payment while no Pi moves. */
export function Simulated() {
  return <span className="sim-flag">Simulated. This is not a live Pi payment.</span>;
}

/** For payments that Pi really handles. */
export function Live() {
  return <span className="live-flag">{SANDBOX ? "Pi test network. Only test Pi moves." : "Live Pi payment. Real Pi moves."}</span>;
}

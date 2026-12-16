/**
 * Pi Network client helpers (Production / Mainnet, unless built with VITE_PI_SANDBOX=true).
 */
import type { Operator } from "@/types";

export const PI_BROWSER_URL = "https://robomeshfjx4977.pinet.com/app/";
export const SANDBOX = import.meta.env.VITE_PI_SANDBOX === "true";
const SDK_URL = "https://sdk.minepi.com/pi-sdk.js";

export type IncompletePayment = {
  identifier: string;
  amount?: number;
  memo?: string;
  transaction?: { txid?: string } | null;
};

export type PaymentCallbacks = {
  onReadyForServerApproval: (paymentId: string) => void;
  onReadyForServerCompletion: (paymentId: string, txid: string) => void;
  onCancel: (paymentId: string) => void;
  onError: (error: Error, payment?: unknown) => void;
};

declare global {
  interface Window {
    Pi?: {
      init: (opts: { version: string; sandbox?: boolean }) => void | Promise<void>;
      authenticate: (
        scopes: string[],
        onIncompletePaymentFound: (payment: IncompletePayment) => void
      ) => Promise<{ accessToken: string; user: { uid: string; username: string } }>;
      createPayment?: (
        paymentData: { amount: number; memo: string; metadata?: Record<string, unknown> },
        callbacks: PaymentCallbacks
      ) => void;
    };
  }
}

export const inPiBrowser = () => /PiBrowser/i.test(navigator.userAgent);

let sdk: Promise<boolean> | null = null;

/** Load the Pi SDK without holding up the page. A failed load can be tried again. */
export function loadPi(timeoutMs = 12000): Promise<boolean> {
  sdk ??= new Promise<boolean>((resolve) => {
    const script = document.createElement("script");
    const end = (ok: boolean) => {
      clearTimeout(timer);
      if (!ok) { script.remove(); sdk = null; }
      resolve(ok);
    };
    const timer = setTimeout(() => end(false), timeoutMs);
    script.src = SDK_URL;
    script.async = true;
    script.onerror = () => end(false);
    script.onload = async () => {
      try {
        await window.Pi!.init({ version: "2.0", sandbox: SANDBOX });
        end(true);
      } catch (error) {
        console.warn("Pi.init failed", error);
        end(false);
      }
    };
    document.head.append(script);
  });
  return sdk;
}

export type SignIn =
  | { ok: true; operator: Operator; incomplete: IncompletePayment | null }
  | { ok: false; reason: "browser" | "sdk" | "cancelled" | "timeout" | "failed"; error: string };

const USE_PI_BROWSER = "Pi sign-in and payments only work inside Pi Browser.";

export async function signInWithPi(): Promise<SignIn> {
  if (!(await loadPi())) {
    return navigator.onLine
      ? { ok: false, reason: "sdk", error: "Pi did not load. Check your connection and try again." }
      : { ok: false, reason: "sdk", error: "You are offline. Reconnect, then sign in." };
  }
  let incomplete: IncompletePayment | null = null;
  // Outside Pi Browser the SDK never answers, so do not wait long there.
  const limit = inPiBrowser() ? 60000 : 5000;
  let timer = 0;
  try {
    const auth = await Promise.race([
      window.Pi!.authenticate(["username", "payments"], (payment) => { incomplete = payment; }),
      new Promise<null>((resolve) => { timer = window.setTimeout(() => resolve(null), limit); }),
    ]);
    if (!auth) {
      return inPiBrowser()
        ? { ok: false, reason: "timeout", error: "Pi did not finish signing you in. Try again." }
        : { ok: false, reason: "browser", error: USE_PI_BROWSER };
    }
    return {
      ok: true, incomplete,
      operator: { username: auth.user.username, uid: auth.user.uid, accessToken: auth.accessToken },
    };
  } catch (error) {
    console.warn("Pi sign-in failed", error);
    if (!inPiBrowser()) return { ok: false, reason: "browser", error: USE_PI_BROWSER };
    return /cancel|denied|reject|declin/i.test(String((error as Error)?.message ?? error))
      ? { ok: false, reason: "cancelled", error: "Sign-in was cancelled." }
      : { ok: false, reason: "failed", error: "Pi could not sign you in. Try again." };
  } finally {
    clearTimeout(timer);
  }
}

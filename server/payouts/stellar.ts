import { Account, Asset, Keypair, Memo, Operation, TransactionBuilder } from "@stellar/stellar-base";
import { ApiError } from "../common/api-error.js";

/** The Pi blockchain is built on Stellar. App-to-user payments are sent from the app wallet with it. */
const NETWORKS = {
  mainnet: { horizon: "https://api.mainnet.minepi.com", passphrase: "Pi Network" },
  testnet: { horizon: "https://api.testnet.minepi.com", passphrase: "Pi Testnet" },
} as const;
const TIMEOUT_MS = 10_000;
/** A built transaction is only valid this long, so after it, one that never landed can be rebuilt safely. */
const VALID_S = 180;

export interface BuiltTx { hash: string; xdr: string; until: number }

export function network() {
  const name = process.env.PI_NETWORK?.trim();
  if (name !== "mainnet" && name !== "testnet") throw new ApiError("Set PI_NETWORK to mainnet or testnet before sending payouts.", "config");
  return NETWORKS[name];
}

function wallet(): Keypair {
  const seed = process.env.PI_WALLET_SEED?.trim();
  if (!seed) throw new ApiError("The app wallet's secret seed is not set up on this server.", "config");
  try { return Keypair.fromSecret(seed); } catch { throw new ApiError("The app wallet's secret seed is not valid.", "config"); }
}

/** The app wallet's public G... address, never the seed. */
export function walletAddress(): string | null {
  try { return wallet().publicKey(); } catch { return null; }
}

async function horizon(path: string, init?: RequestInit): Promise<{ status: number; data: any }> {
  try {
    const response = await fetch(network().horizon + path, { ...init, redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: response.status, data: await response.json().catch(() => null) };
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError("The Pi blockchain did not answer in time.", "unreachable", true);
  }
}

/** Build and sign a payment of `amount` Pi to `to`, with the Pi payment id as its memo. Not sent yet. */
export async function buildPayment(to: string, amount: number, paymentId: string): Promise<BuiltTx> {
  const me = wallet();
  const [account, fees] = await Promise.all([horizon(`/accounts/${me.publicKey()}`), horizon("/fee_stats")]);
  if (account.status !== 200 || typeof account.data?.sequence !== "string") throw new ApiError("The app wallet could not be read on the Pi blockchain.", "unreachable", true);
  const fee = String(Number(fees.data?.last_ledger_base_fee) || 100000);
  const tx = new TransactionBuilder(new Account(me.publicKey(), account.data.sequence), { fee, networkPassphrase: network().passphrase })
    .addOperation(Operation.payment({ destination: to, asset: Asset.native(), amount: amount.toFixed(7) }))
    .addMemo(Memo.text(paymentId))
    .setTimeout(VALID_S)
    .build();
  tx.sign(me);
  return { hash: tx.hash().toString("hex"), xdr: tx.toXDR(), until: Number(tx.timeBounds!.maxTime) * 1000 };
}

/** "landed": it is on the chain. "missing": it is not, yet. */
export async function lookUp(hash: string): Promise<"landed" | "failed" | "missing"> {
  const { status, data } = await horizon(`/transactions/${hash}`);
  if (status === 404) return "missing";
  if (status !== 200) throw new ApiError("The Pi blockchain could not be read.", "unreachable", true);
  return data?.successful === false ? "failed" : "landed";
}

/** Send it. Throws "rejected" when the chain refused it for good, "unreachable" when it may still land. */
export async function submit(xdr: string): Promise<void> {
  const { status, data } = await horizon("/transactions", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ tx: xdr }),
  });
  if (status === 200) return;
  if (status === 400) {
    const codes = data?.extras?.result_codes;
    throw new ApiError(`The Pi blockchain refused the payout (${[codes?.transaction, ...(codes?.operations ?? [])].filter(Boolean).join(", ") || "400"}).`, "rejected");
  }
  throw new ApiError("The Pi blockchain did not take the payout yet.", "unreachable", true);
}

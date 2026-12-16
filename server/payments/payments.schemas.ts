import { z } from "zod";

const text = (label: string, max: number) =>
  z.string({ error: `${label} is required.` }).trim().min(1, `${label} is required.`).max(max, `${label} is too long.`);

/** Pi ids are plain tokens. Anything that could alter a URL is refused. */
const token = (label: string) => text(label, 128).regex(/^[A-Za-z0-9_-]+$/, `${label} is not valid.`);

const AMOUNT = "Amount must be a positive Pi value up to 10000.";

export const settlementSchema = z.object({
  title: text("Task title", 80),
  awardedAgent: text("Awarded agent", 40),
  // Pi has seven decimal places; anything smaller is nothing.
  amount: z.number({ error: AMOUNT }).min(1e-7, AMOUNT).max(10000, AMOUNT),
  /** On the shared mesh: its id and key, so the server can check the price and the work */
  task: z.object({ id: token("Task"), key: token("Task key") }).optional(),
});
export const paymentSchema = z.object({ paymentId: token("Payment") });
export const completeSchema = paymentSchema.extend({ txid: token("Transaction") });
export const resumeSchema = paymentSchema.extend({ txid: token("Transaction").optional() });

export type SettlementInput = z.infer<typeof settlementSchema>;
export type PaymentInput = z.infer<typeof paymentSchema>;
export type CompleteInput = z.infer<typeof completeSchema>;
export type ResumeInput = z.infer<typeof resumeSchema>;

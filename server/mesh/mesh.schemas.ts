import { z } from "zod";

/** One line of visible text: no line breaks, control or direction-changing characters. */
const line = (label: string, max: number) =>
  z.string({ error: `${label} is required.` })
    .transform((s) => s.replace(/[\p{Cc}\p{Cf}]/gu, " ").replace(/\s+/g, " ").trim())
    .pipe(z.string().min(1, `${label} is required.`).max(max, `${label} is too long.`));
const PRICE = "Amount must be from 0.05 to 10000 Pi.";
const price = z.number({ error: PRICE }).min(0.05, PRICE).max(10000, PRICE).transform((n) => +n.toFixed(2));
const capability = line("Capability", 30).transform((s) => s.toLowerCase());
const id = z.string({ error: "That id is not valid." }).regex(/^[a-z0-9_]{1,40}$/, "That id is not valid.");

export const agentSchema = z.object({
  name: line("Name", 40), maker: line("Maker", 40), role: line("Role", 40),
  capabilities: z.array(capability, { error: "Capabilities must be a list." }).min(1, "List at least one capability.").max(8, "List up to 8 capabilities.")
    .transform((list) => [...new Set(list)]),
});
export const bidSchema = z.object({ taskId: id, amount: price, eta: line("Time estimate", 20) });
export const workSchema = z.object({
  taskId: id, summary: line("Summary", 160), telemetry: line("Telemetry", 200).optional(), outputHash: line("Output hash", 128).optional(),
});
export const taskSchema = z.object({ title: line("Task title", 80), requester: line("Requester", 40), offer: price, needs: capability.nullish() });
export const actionSchema = z.discriminatedUnion("action", [
  /** A new round. `limit` is the most the operator will pay; `fresh` clears the old bids. */
  z.object({ action: z.literal("ask"), limit: price.nullish(), fresh: z.boolean().optional() }),
  z.object({ action: z.literal("award"), agentId: id.nullable(), name: line("Agent name", 40), amount: price }),
  z.object({ action: z.literal("done"), summary: line("Summary", 160) }),
  z.object({ action: z.literal("reopen") }),
  z.object({ action: z.literal("cancel") }),
], { error: "That action is not known." });

export type AgentInput = z.infer<typeof agentSchema>;
export type BidInput = z.infer<typeof bidSchema>;
export type WorkInput = z.infer<typeof workSchema>;
export type TaskInput = z.infer<typeof taskSchema>;
export type ActionInput = z.infer<typeof actionSchema>;

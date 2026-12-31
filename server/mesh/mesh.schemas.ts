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

const PUBLIC_KEY = "The public key must be a 32-byte Ed25519 key in base64url.";
export const agentSchema = z.object({
  name: line("Name", 40), maker: line("Maker", 40), role: line("Role", 40),
  capabilities: z.array(capability, { error: "Capabilities must be a list." }).min(1, "List at least one capability.").max(8, "List up to 8 capabilities.")
    .transform((list) => [...new Set(list)]),
  /** Optional. With it the agent keeps its id and record, and must sign every call. */
  publicKey: z.string({ error: PUBLIC_KEY }).regex(/^[A-Za-z0-9_-]{43}$/, PUBLIC_KEY).optional(),
  /** Optional: whether a real machine, a simulated one or software is behind this agent. */
  kind: z.enum(["device", "simulator", "software"], { error: "Kind must be device, simulator or software." }).optional(),
});
const REFUND = "Refund must be from 0.01 Pi up to the amount paid.";
const refund = z.number({ error: REFUND }).min(0, REFUND).max(10000, REFUND).transform((n) => +n.toFixed(2));
/** An agent's answer to a dispute: give the refund asked for, or say why not. */
export const answerSchema = z.object({ taskId: id, accept: z.boolean({ error: "Say whether you accept the refund." }), note: line("Note", 200).optional() });
/** The agent could not do the job it won. */
export const failSchema = z.object({ taskId: id, reason: line("Reason", 160) });
export const claimSchema = z.object({ code: z.string({ error: "Enter the claim code." }).trim().regex(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/, "That claim code is not valid.") });
export const resolveSchema = z.object({ refund });
export const verifySchema = z.object({ verified: z.boolean({ error: "Say whether the maker is verified." }) });
export const bidSchema = z.object({ taskId: id, amount: price, eta: line("Time estimate", 20) });
export const workSchema = z.object({
  taskId: id, summary: line("Summary", 160), telemetry: line("Telemetry", 200).optional(), outputHash: line("Output hash", 128).optional(),
});
export const taskSchema = z.object({ title: line("Task title", 80), requester: line("Requester", 40), offer: price, needs: capability.nullish() });
/** An agent that won a task posts a subtask under it. */
export const subtaskSchema = z.object({
  parentId: id,
  title: line("Task title", 80),
  offer: price,
  needs: capability.nullish(),
});
export const placeSchema = z.object({
  name: line("Place name", 40),
  x: z.number({ error: "x must be a number." }).min(-10000).max(10000),
  y: z.number({ error: "y must be a number." }).min(-10000).max(10000),
  theta: z.number().min(-Math.PI).max(Math.PI).nullish(),
});
export const observationSchema = z.object({
  text: line("Observation", 200),
  placeId: id.nullish(),
});
export const actionSchema = z.discriminatedUnion("action", [
  /** A new round. `limit` is the most the operator will pay; `fresh` clears the old bids. */
  z.object({ action: z.literal("ask"), limit: price.nullish(), fresh: z.boolean().optional() }),
  z.object({ action: z.literal("award"), agentId: id.nullable(), name: line("Agent name", 40), amount: price }),
  z.object({ action: z.literal("done"), summary: line("Summary", 160) }),
  z.object({ action: z.literal("reopen") }),
  z.object({ action: z.literal("cancel") }),
  /** Accept the work now, without waiting for the dispute window to end. */
  z.object({ action: z.literal("release") }),
  z.object({ action: z.literal("dispute"), reason: line("Reason", 200), refund: refund.refine((n) => n >= 0.01, REFUND) }),
  /** Automatic picking. The robot and price are repeated, so what is approved is what was on screen. */
  z.object({ action: z.literal("approve"), agentId: id, amount: price }),
  z.object({ action: z.literal("decline"), agentId: id }),
  /** Choose by hand from here on */
  z.object({ action: z.literal("manual") }),
  /** The robot that went quiet has stopped, or is out of the way: another may be sent */
  z.object({ action: z.literal("safe") }),
], { error: "That action is not known." });
const MINUTES = "The time limit must be from 1 minute to 7 days.";
/** Turn automatic picking on for an open job. The task key says it is theirs; Pi says who they are. */
export const autoSchema = z.object({
  key: z.string({ error: "The job key is missing." }).min(1).max(200),
  maxMinutes: z.number({ error: MINUTES }).int(MINUTES).min(1, MINUTES).max(10080, MINUTES).nullish(),
});

export type AgentInput = z.infer<typeof agentSchema>;
export type BidInput = z.infer<typeof bidSchema>;
export type WorkInput = z.infer<typeof workSchema>;
export type TaskInput = z.infer<typeof taskSchema>;
export type SubtaskInput = z.infer<typeof subtaskSchema>;
export type PlaceInput = z.infer<typeof placeSchema>;
export type ObservationInput = z.infer<typeof observationSchema>;
export type ActionInput = z.infer<typeof actionSchema>;
export type AutoInput = z.infer<typeof autoSchema>;
export type AnswerInput = z.infer<typeof answerSchema>;
export type ClaimInput = z.infer<typeof claimSchema>;
export type FailInput = z.infer<typeof failSchema>;

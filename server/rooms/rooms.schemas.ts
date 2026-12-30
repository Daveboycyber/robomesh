import { z } from "zod";

const KEY = "The public key must be a 32-byte Ed25519 key in base64url.";
const publicKey = z.string({ error: KEY }).regex(/^[A-Za-z0-9_-]{43}$/, KEY);
const NATS = "The connection key is not valid.";
/** Made by the client for one connection. Its private half never leaves the client. */
const natsKey = z.string({ error: NATS }).regex(/^U[A-Z2-7]{55}$/, NATS);
const agentId = z.string({ error: "That robot id is not valid." }).regex(/^ag_(?:[a-f0-9]{12}|[a-f0-9]{32})$/, "That robot id is not valid.");

export const operatorSchema = z.object({
  publicKey,
  /** Without it, only the state of the room comes back */
  natsKey: natsKey.optional(),
  /** This device lost the room's keys: start the room again with new ones */
  fresh: z.boolean().optional(),
});
export const robotSchema = z.object({
  natsKey,
  keyPackage: z.string().regex(/^[A-Za-z0-9_-]{100,6000}$/, "The key package is not valid.").optional(),
});
export const memberSchema = z.object({
  agentId, action: z.enum(["accept", "refuse", "remove"], { error: "That action is not known." }),
});
export const progressSchema = z.object({
  epoch: z.number().int().min(0).max(1e6).optional(),
  /** The operator's device has read everything and deleted its keys: the relay's copy can go */
  finished: z.boolean().optional(),
});
export const receiptSchema = z.object({
  room: z.string().regex(/^rm_[a-f0-9]{24}$/), key: publicKey, count: z.number().int().min(0).max(1e9),
  head: z.string().regex(/^(?:[a-f0-9]{64})?$/), at: z.number().int().min(0), sig: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
}, { error: "The receipt is not valid." });

export type OperatorInput = z.infer<typeof operatorSchema>;
export type RobotInput = z.infer<typeof robotSchema>;
export type MemberInput = z.infer<typeof memberSchema>;
export type ProgressInput = z.infer<typeof progressSchema>;
export type ReceiptInput = z.infer<typeof receiptSchema>;

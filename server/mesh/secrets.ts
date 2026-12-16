import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Request } from "express";

export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
export const newId = (prefix: string) => `${prefix}_${randomBytes(6).toString("hex")}`;
export const newKey = () => randomBytes(24).toString("hex");

/** Only hashes are stored, so reading the database does not give anyone a key. */
export function matches(key: string, hash: string): boolean {
  const given = Buffer.from(sha256(key)), kept = Buffer.from(hash);
  return given.length === kept.length && timingSafeEqual(given, kept);
}
export const bearer = (req: Request) => /^Bearer ([\x21-\x7e]{1,200})$/.exec(req.headers.authorization ?? "")?.[1] ?? "";

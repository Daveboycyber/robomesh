import type { RoomMessage } from "../../comms/client/link.mjs";

/** Bodies are whatever the robot sent, so show the known shapes well and the rest as text. */
export function roomWords({ kind, body }: RoomMessage): string {
  let data: unknown;
  try { data = JSON.parse(body); } catch { return body; }
  if (!data || typeof data !== "object") return String(data);
  const { text, ...rest } = data as Record<string, unknown>;
  const facts = Object.entries(rest).map(([name, value]) => `${name} ${typeof value === "object" ? JSON.stringify(value) : value}`).join(", ");
  return [typeof text === "string" ? text : "", kind === "location" && facts ? `At ${facts}` : facts].filter(Boolean).join(" · ");
}

export type RoomKind = "instruction" | "status" | "note" | "location" | "map" | "camera" | "cargo";
export interface RoomMember { id: string; name: string; role: "operator" | "hired" | "helper"; key: string; me: boolean; paired: boolean; asksCode: boolean }
export interface RoomMessage { id: string; kind: RoomKind; body: string; at: number; from: string; sig: string }
export interface RoomView {
  room: string; role: RoomMember["role"]; joined: boolean; closed: string | null; until: number; epoch: number;
  members: RoomMember[]; privateBlocked: string | null; pairCode: string | null; paired: string[]; queued: number;
  messages: RoomMessage[]; lastSeq: number;
}
export interface Receipt { room: string; key: string; count: number; head: string; at: number; sig: string }
export interface ServerMember { id: string; name: string; role: "hired" | "helper"; key: string; state: "waiting" | "in" | "refused" | "out"; at: number }
export interface RoomAnswer {
  open: boolean; disputeKey?: string | null; keyPackages?: Record<string, string>;
  room: { id: string; taskId: string; until: number; epoch: number; operatorKey: string; members: ServerMember[]; receipts: Receipt[] };
}
export type RoomEvent = { type: string; reason?: string; message?: RoomMessage; from?: RoomMember; member?: RoomMember | string };
export type LinkStatus = "connecting" | "online" | "offline" | "waiting" | "closed";
export class RoomLink {
  constructor(options: {
    Room: unknown; side: "operator" | "robot"; identity: Uint8Array;
    api: { ask(input: object): Promise<any>; progress?(input: object): Promise<unknown>; receipt(receipt: Receipt): Promise<unknown> };
    storage: { load(): Promise<Uint8Array | null>; save(bytes: Uint8Array): Promise<void>; remove(): Promise<void> };
    pairs?: { load(): Promise<string[]>; save(keys: string[]): Promise<void> };
    onEvent?: (event: RoomEvent) => void; onChange?: () => void; pollMs?: number;
  });
  readonly status: LinkStatus;
  readonly problem: string | null;
  readonly server: RoomAnswer | null;
  start(): Promise<void>;
  stop(): Promise<void>;
  view(): RoomView | null;
  send(kind: RoomKind, body: unknown): string | null;
  pair(member: string, code: string): void;
  bundle(ids: string[], reviewerKey: string): string;
  flushed(ms?: number): Promise<boolean>;
  finish(reason?: string, keepMessages?: boolean): Promise<void>;
}

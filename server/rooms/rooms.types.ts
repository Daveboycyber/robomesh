/** Why this member is, or is not, in the room. The encryption keys never reach this server. */
export type MemberState =
  | "waiting" // a helper the operator has not decided about
  | "in"
  | "refused"
  | "out"; // taken out, or its part of the job is over

export interface RoomMember {
  id: string; name: string; role: "hired" | "helper";
  /** Identity key: public */
  key: string;
  /** What the operator's device needs to let it in: public keys, signed by the robot */
  keyPackage: string | null;
  state: MemberState;
  at: number;
}

/** A signed count and fingerprint of the messages a member saw. Says nothing about what was in them. */
export interface RoomReceipt { room: string; key: string; count: number; head: string; at: number; sig: string }

/** All that RoboMesh keeps about a room: who, which version of the keys, and until when. */
export interface RoomRecord {
  id: string; taskId: string;
  /** The award it belongs to. A job awarded again gets a new room. */
  awardAt: number;
  until: number;
  operatorKey: string; operatorName: string;
  members: RoomMember[];
  epoch: number;
  receipts: RoomReceipt[];
  /** The relay has a stream for it */
  stream: boolean;
  created: number;
}

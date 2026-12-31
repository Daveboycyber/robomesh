export interface SpendingCapConfig {
  maxPerTaskUsd: number;
  maxPerHourUsd: number;
  maxPerRobotDayUsd: number;
}

/** Money set aside for one choice of robot. Its id is what frees it again, so it is freed once. */
export interface Reservation {
  id: string;
  /** The operator, as a hash of their Pi user id */
  operator: string;
  agentId: string;
}

/** Why a robot is held to a job that nobody has heard about, or that is late. */
export interface Stalled { reason: "offline" | "late"; at: number }

/** Automatic picking, on one job. */
export interface Auto {
  /** The operator, as a hash of their Pi user id. Private */
  operator: string;
  /** How long the robot has, from when it is approved. Null: no deadline */
  maxMinutes: number | null;
  /** Times the job was given to another robot without a person deciding */
  redispatches: number;
  /** Robots the operator refused, or that could not do it */
  skip: string[];
  /** Chosen, and waiting for the operator to approve. It has not been told to start */
  pick: { agentId: string; name: string; amount: number; usd: number; at: number; until: number } | null;
  /** Private */
  spend: Reservation | null;
  /** Checks in a row that heard nothing from the robot, and when the last was counted */
  missed: number;
  checkedAt: number;
  /** A physical robot that may still be working. Nobody else is sent until it is known to have stopped */
  stalled: Stalled | null;
  /** Nothing is picked any more: the operator never answered, or it is now for a person to decide */
  stopped: "no-answer" | "human" | null;
  /** Why nobody was picked at the last look */
  waiting: string | null;
}

/** Tells a robot that a job is no longer its own. Signed by RoboMesh over `cancelLines`. */
export interface Cancel { agentId: string; at: number; sig: string | null }

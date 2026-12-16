import type { Agent, Task, LedgerEntry } from "../types/index.ts";
import { createSeedData } from "./seed.mjs";

const initial = createSeedData();

export const seedAgents: Agent[] = initial.agents as Agent[];
export const seedTasks: Task[] = initial.tasks as Task[];
export const seedLedger: LedgerEntry[] = initial.ledger as LedgerEntry[];

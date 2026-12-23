import type { LedgerEntry, Task } from "@/types";

/** One task, three manufacturers, from a quote to a simulated settlement. */
export function guidedExample(now = Date.now()): { task: Task; ledger: LedgerEntry } {
  const amount = 1.56;
  const fee = 0.05;
  const owner = +(amount - fee).toFixed(2);
  const physical = +((owner * 0.8).toFixed(2));
  const compute = +(owner - physical).toFixed(2);
  const task: Task = {
    id: "example",
    title: "Inspect dock 4",
    description: "One task bid on by three manufacturers. Simulated while wallet approval is pending.",
    requester: "Atlas-7",
    requesterId: "atlas",
    amount,
    offer: 2,
    needs: "inspect",
    status: "settled",
    round: 1,
    awardedTo: "forge",
    bids: [
      { agentId: "forge", amount: 1.56, eta: "4 min", round: 1, active: true, note: "Anvil Lab" },
      { agentId: "harbor", amount: 1.72, eta: "6 min", round: 1, active: true, note: "Dock OS" },
      { agentId: "nimbus", amount: 1.8, eta: "8 min", round: 1, active: true, note: "Fieldline" },
    ],
    proof: {
      summary: "Dock 4 inspected. Seal intact, no obstruction.",
      telemetry: "lidar: ok; battery: 86%",
      outputHash: "example-proof",
      digest: "a".repeat(64),
      at: now,
      by: "agent",
    },
    settlement: { amount, physical, compute, fee, refund: 0 },
    history: [
      { id: "ex1", at: now - 4000, type: "opened", message: "Atlas-7 offered up to 2.00 Pi", round: 1 },
      { id: "ex2", at: now - 3000, type: "bid", message: "Forge (Anvil Lab) quoted 1.56 Pi", round: 1 },
      { id: "ex3", at: now - 2800, type: "bid", message: "Harbor (Dock OS) quoted 1.72 Pi", round: 1 },
      { id: "ex4", at: now - 2600, type: "bid", message: "Nimbus (Fieldline) quoted 1.80 Pi", round: 1 },
      { id: "ex5", at: now - 2000, type: "award", message: "Awarded to Forge at 1.56 Pi", round: 1 },
      { id: "ex6", at: now - 1000, type: "done", message: "Forge filed a signed report", round: 1 },
    ],
    createdAt: now - 4000,
  };
  const ledger: LedgerEntry = {
    id: "example-ledger",
    text: "Inspect dock 4 settled to Forge's owner",
    pi: amount,
    at: now,
    taskId: task.id,
    splits: [
      { role: "physical", label: "Physical · Forge", pi: physical, agentId: "forge" },
      { role: "compute", label: "Compute", pi: compute },
      { role: "fee", label: "RoboMesh fee", pi: fee },
      { role: "refund", label: "Refund", pi: 0 },
    ],
  };
  return { task, ledger };
}

/**
 * Keeps time for automatic picking. Vercel cannot keep a process running, so this small program calls
 * RoboMesh every 30 seconds, and RoboMesh does the work: the Pi price, picking, and offline robots.
 * It holds no job data. If it stops, nothing new is picked and nobody is replaced until it is back.
 *
 *   ROBOMESH_URL=http://localhost:3000 CRON_SECRET=... node worker/protocol-worker.mjs
 */
const site = (process.env.ROBOMESH_URL ?? "https://robomesh.vercel.app").replace(/\/$/, "");
const secret = process.env.CRON_SECRET?.trim();
const everyMs = Number(process.env.EVERY_MS) || 30_000;
if (!secret) { console.error("CRON_SECRET is not set."); process.exit(1); }

let last = "";
/** Say something only when it changes, so the log stays readable. */
const say = (text) => { if (text !== last) { last = text; console.log(`${new Date().toISOString()} ${text}`); } };

async function tick() {
  const response = await fetch(`${site}/api/cron/protocol`, {
    headers: { Authorization: `Bearer ${secret}` }, redirect: "error", signal: AbortSignal.timeout(25_000),
  });
  const data = await response.json().catch(() => null);
  if (!data?.ok) return say(`refused (${response.status}): ${data?.error ?? "unreadable answer"}`);
  if (!data.on) return say("automatic picking is off on this server");
  say(`running${data.priced ? "" : ", but there is no trusted Pi price"}${data.failed ? `, ${data.failed} jobs could not be checked` : ""}`);
}

for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => process.exit(0));
for (;;) {
  const started = Date.now();
  await tick().catch((error) => say(`no answer: ${error.message}`));
  await new Promise((done) => setTimeout(done, Math.max(1000, everyMs - (Date.now() - started))));
}

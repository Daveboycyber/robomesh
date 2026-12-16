import { createApp } from "./app.js";

const port = Number(process.env.API_PORT ?? 3001);
const app = await createApp();
await app.listen(port, "127.0.0.1");
console.log(`RoboMesh API on http://127.0.0.1:${port}/api/readiness`);

import type { IncomingMessage, ServerResponse } from "node:http";
import { createApp } from "../server/app.js";

type Handler = (req: IncomingMessage, res: ServerResponse) => void;
let ready: Promise<Handler> | undefined;

async function boot(): Promise<Handler> {
  const app = await createApp();
  await app.init();
  return app.getHttpAdapter().getInstance() as Handler;
}

/** Vercel entry: every /api/* request lands here (see vercel.json). The app is built once. */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  ready ??= boot().catch((error: unknown) => {
    ready = undefined; // a failed start must not stick to this instance
    throw error;
  });
  (await ready)(req, res);
}

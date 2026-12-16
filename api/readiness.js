import { apiKey, isSandboxMode } from "./_lib/payments.mjs";
import { isKvConfigured } from "./_lib/store.mjs";

export default function handler(req, res) {
  if (req.method !== "GET") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  res.status(200).json({
    ok: true,
    apiKeyConfigured: Boolean(apiKey()),
    kvConfigured: isKvConfigured(),
    sandbox: isSandboxMode(),
  });
}

import { piUserMe, publicError, signSession } from "./_lib/payments.mjs";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const me = await piUserMe(body.accessToken);
    const sessionToken = signSession(me.uid, me.username);
    res.status(200).json({
      ok: true,
      uid: me.uid,
      username: me.username,
      verified: true,
      sessionToken,
    });
  } catch (error) {
    res.status(401).json({ ok: false, error: publicError(error) });
  }
}

/** The encrypted room for Node.js connectors: the room's code from disk, and its state in a private file. */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as wasm from "../pkg/room.js";
import { RoomLink } from "./link.mjs";

/** Node.js gives up on an address after 250 ms, which a far relay or a weak signal can exceed. Then no connection is made at all. */
setDefaultAutoSelectFamilyAttemptTimeout(2500);

const PKG = join(dirname(fileURLToPath(import.meta.url)), "../pkg/room_bg.wasm");
let ready = false;
export function loadRoom() {
  if (!ready) { wasm.initSync({ module: readFileSync(PKG) }); ready = true; }
  return wasm.Room;
}

const readable = (file) => { try { return readFileSync(file); } catch (error) { if (error.code === "ENOENT") return null; throw error; } };
/** Written beside and then renamed, so a power cut leaves the old file or the new one, never half. */
function keep(file, data) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.new`, data, { mode: 0o600, flush: true });
  renameSync(`${file}.new`, file);
}
export const fileStorage = (file) => ({
  load: async () => readable(file),
  save: async (bytes) => keep(file, bytes),
  remove: async () => rmSync(file, { force: true }),
});
export const filePairs = (file) => ({
  load: async () => JSON.parse(readable(file)?.toString() ?? "[]"),
  save: async (keys) => keep(file, JSON.stringify([...new Set([...JSON.parse(readable(file)?.toString() ?? "[]"), ...keys])])),
});

/**
 * A robot's place in the room of the job it is on.
 * `mesh` is the signed client from connectors/lib/mesh-agent.mjs, `folder` is where state is kept.
 */
export function robotRoom({ mesh, taskId, identity, folder, ...more }) {
  return new RoomLink({
    Room: loadRoom(), side: "robot", identity,
    api: {
      ask: (input) => mesh.call("POST", `/rooms/${taskId}/robot`, input),
      receipt: (receipt) => mesh.call("POST", `/rooms/${taskId}/receipts`, receipt),
    },
    storage: fileStorage(join(folder, `${taskId}.room.json`)),
    pairs: filePairs(join(folder, "paired.room.json")),
    ...more,
  });
}

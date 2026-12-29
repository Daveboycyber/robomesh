/**
 * The encrypted room for the job a connector is on. Everything here is best effort: a robot does
 * its job the same with no room, no relay or no signal, so nothing in this file ever throws at it.
 *
 *   room.status("On my way")             readable by everyone in the room
 *   room.location({ x: 1, y: 2 })        held back until the operator has paired; false if so
 *   room.onMessage(({ kind, body, from }) => …)
 */
import { join } from "node:path";

const NONE = { status: () => false, location: () => false, send: () => false, onMessage: () => {}, leave: async () => {}, stop: async () => {} };

export async function jobRoom({ mesh, task, privateKey, folder, log }) {
  // Off, or a server without them. The packages it needs are loaded only when there is a room.
  if (process.env.ROBOMESH_ROOMS === "off") return NONE;
  try {
    if (!(await mesh.call("GET", "/readiness")).encryptedRooms) return NONE;
    const { robotRoom } = await import("../../comms/client/node.mjs");
    const listeners = [];
    let shown = null, blocked = false;
    const link = robotRoom({
      mesh, folder,
      taskId: task.parentId ?? task.id, // a helper joins the room of the whole job
      identity: Buffer.from(privateKey.export({ format: "jwk" }).d, "base64url"),
      onEvent(e) {
        if (e.type === "message") {
          let body;
          try { body = JSON.parse(e.message.body); } catch { return; }
          for (const f of listeners) {
            Promise.resolve().then(() => f({ kind: e.message.kind, body, from: e.from.name })).catch((error) => log(`  room: ${error.message}`));
          }
        } else if (e.type === "joined") log("  in the encrypted room");
        else if (e.type === "paired") log(`  paired with ${e.member.name}`);
        else if (e.type === "closed") log(`  the room closed: ${e.reason}`);
        else if (e.type === "pairingFailed" || e.type === "rejected") log(`  room: ${e.reason}`);
      },
      onChange() {
        const view = link.view();
        const unpaired = view?.joined && view.members.some((m) => m.role === "operator" && !m.paired);
        if (unpaired && view.pairCode !== shown) {
          shown = view.pairCode;
          log(`  give the operator this pairing code, by phone or in person, not through RoboMesh: ${shown}`);
        }
      },
    });
    link.start().catch((error) => log(`  room: ${error.message}`));
    const send = (kind, body) => {
      try {
        link.send(kind, body);
        return true;
      } catch (error) {
        if (error.code === "not-paired" && !blocked) { blocked = true; log("  not paired yet, so the location stays on the robot"); }
        return false;
      }
    };
    return {
      send, status: (text) => send("status", { text }), location: (where) => send("location", where),
      onMessage: (f) => listeners.push(f),
      leave: () => link.finish().catch((error) => log(`  room: ${error.message}`)),
      stop: () => link.stop().catch(() => {}),
    };
  } catch (error) {
    log(`  no encrypted room for this job: ${error.message}`);
    return NONE;
  }
}
export const roomFolder = (keyFile) => join(`${keyFile}.rooms`);

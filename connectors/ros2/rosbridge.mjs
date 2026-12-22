/**
 * A small client for rosbridge (the rosbridge v2 protocol over WebSocket), the usual way to reach
 * a ROS 2 robot from outside ROS. Uses Node's built-in WebSocket, so no packages.
 *
 *   const ros = await rosbridge("ws://localhost:9090");
 *   ros.subscribe("/odom", "nav_msgs/msg/Odometry", (msg) => ...);
 *   ros.publish("/cmd_vel", "geometry_msgs/msg/Twist", { linear: {...}, angular: {...} });
 *   await ros.call("/spawn", "turtlesim/srv/Spawn", { x: 1, y: 1 });
 *   await ros.action("/navigate_to_pose", "nav2_msgs/action/NavigateToPose", goal, onFeedback);
 */
import { randomUUID } from "node:crypto";

const CALL_TIMEOUT_MS = 15_000;

export function rosbridge(url, { onClose } = {}) {
  return new Promise((ready, fail) => {
    const ws = new WebSocket(url);
    const waiting = new Map(); // id -> { resolve, reject, feedback }
    const listeners = new Map(); // topic -> Set<fn>
    const advertised = new Set();
    let open = false;

    const send = (msg) => {
      if (ws.readyState !== WebSocket.OPEN) throw new Error(`rosbridge at ${url} is not connected`);
      ws.send(JSON.stringify(msg));
    };

    ws.addEventListener("open", () => { open = true; ready(api); });
    ws.addEventListener("error", () => { if (!open) fail(new Error(`Could not reach rosbridge at ${url}`)); });
    ws.addEventListener("close", () => {
      for (const { reject } of waiting.values()) reject(new Error("rosbridge closed the connection"));
      waiting.clear();
      if (open) onClose?.();
    });
    ws.addEventListener("message", (event) => {
      let msg;
      try { msg = JSON.parse(typeof event.data === "string" ? event.data : Buffer.from(event.data).toString()); } catch { return; }
      if (msg.op === "publish") {
        for (const fn of listeners.get(msg.topic) ?? []) fn(msg.msg);
        return;
      }
      const pending = msg.id && waiting.get(msg.id);
      if (!pending) return;
      if (msg.op === "action_feedback") return pending.feedback?.(msg.values);
      waiting.delete(msg.id);
      if (msg.op === "service_response") {
        msg.result === false ? pending.reject(new Error(`${msg.service}: ${JSON.stringify(msg.values)}`)) : pending.resolve(msg.values);
      } else if (msg.op === "action_result") {
        pending.resolve({ status: msg.status, values: msg.values, ok: msg.result !== false });
      } else if (msg.op === "status" && msg.level === "error") {
        pending.reject(new Error(msg.msg));
      }
    });

    function expect(id, timeoutMs, feedback) {
      return new Promise((resolve, reject) => {
        const timer = timeoutMs ? setTimeout(() => { waiting.delete(id); reject(new Error("rosbridge did not answer in time")); }, timeoutMs) : null;
        const done = (fn) => (value) => { if (timer) clearTimeout(timer); fn(value); };
        waiting.set(id, { resolve: done(resolve), reject: done(reject), feedback });
      });
    }

    const api = {
      url,
      subscribe(topic, type, fn, { throttleMs = 0 } = {}) {
        if (!listeners.has(topic)) {
          listeners.set(topic, new Set());
          send({ op: "subscribe", id: `sub:${topic}`, topic, type, throttle_rate: throttleMs, queue_length: 1 });
        }
        listeners.get(topic).add(fn);
        return () => listeners.get(topic)?.delete(fn);
      },
      /** The next message on a topic. */
      once(topic, type, timeoutMs = 5000) {
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => { off(); reject(new Error(`Nothing on ${topic} within ${timeoutMs / 1000} s. Is the robot running?`)); }, timeoutMs);
          const off = api.subscribe(topic, type, (msg) => { clearTimeout(timer); off(); resolve(msg); });
        });
      },
      publish(topic, type, msg) {
        if (!advertised.has(topic)) { send({ op: "advertise", topic, type }); advertised.add(topic); }
        send({ op: "publish", topic, msg });
      },
      call(service, type, args = {}, timeoutMs = CALL_TIMEOUT_MS) {
        const id = `call:${randomUUID()}`;
        const result = expect(id, timeoutMs);
        send({ op: "call_service", id, service, type, args });
        return result;
      },
      /** Send an action goal and wait for its result. `abort` cancels it on the robot. */
      action(action, type, args, onFeedback, { timeoutMs = 10 * 60_000, signal } = {}) {
        const id = `goal:${randomUUID()}`;
        const result = expect(id, timeoutMs, onFeedback);
        send({ op: "send_action_goal", id, action, action_type: type, args, feedback: true });
        signal?.addEventListener("abort", () => { try { send({ op: "cancel_action_goal", id, action }); } catch { /* closed */ } });
        return result;
      },
      close() { ws.close(); },
    };
  });
}

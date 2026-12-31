/**
 * Puts a ROS 2 robot on the RoboMesh shared mesh, through rosbridge.
 *
 *   ROSBRIDGE_URL=ws://localhost:9090 ROBOMESH_URL=http://localhost:3000 node connectors/ros2/agent.mjs
 *
 * Two kinds of robot:
 *   ROS_MODE=nav2       Any robot running Nav2, such as TurtleBot 4 (real or in Gazebo). Jobs become
 *                       NavigateToPose goals; position comes from /odom.
 *   ROS_MODE=turtlesim  The turtlesim robot, for trying it with nothing else installed (the default).
 *                       Drives it with /turtle1/cmd_vel, closing the loop on /turtle1/pose.
 *
 * Where to go comes from the task title: a place from PLACES_FILE (JSON: { "dock": { "x": 1, "y": 1 } }),
 * or coordinates, "Go to 3.5, 2". A title with neither gets no bid.
 * Price: BASE_PI plus PI_PER_M for each metre to drive (0.2 and 0.1 by default), within the offer.
 */
import { fileURLToPath } from "node:url";
import { publishPlace, runAgent, sha256 } from "../lib/mesh-agent.mjs";
import { loadPlaces, mapPoint, namedPlace } from "../lib/places.mjs";
import { rosbridge } from "./rosbridge.mjs";

const env = process.env;
const MODE = env.ROS_MODE ?? "turtlesim";

/** Turtlesim's world is 11 x 11 metres. Nav2 places come from your own map. */
export const TURTLE_PLACES = { dock: { x: 1, y: 1 }, "rack 4": { x: 9, y: 9 }, charger: { x: 1, y: 10 }, "loading bay": { x: 10, y: 2 }, center: { x: 5.5, y: 5.5 } };

export const where = (title, places) => namedPlace(title, places) ?? mapPoint(title);
const yawOf = (q) => Math.atan2(2 * (q.w * q.z + q.x * q.y), 1 - 2 * (q.y * q.y + q.z * q.z));
const angle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Price: what it costs to drive there, within what is on offer. Null: not worth it, or not reachable. */
export function quote(task, from, to, { base = 0.2, perM = 0.1 } = {}) {
  const metres = Math.hypot(to.x - from.x, to.y - from.y);
  const cost = base + perM * metres;
  const most = task.limit ?? task.offer;
  if (cost > most) return null;
  return +Math.max(cost, Math.min(most, task.offer * 0.9 - 0.05 * (task.round - 1))).toFixed(2);
}

/** A record of the drive: where it was, every half second, and a fingerprint of that. */
function trace() {
  const points = [];
  let last = 0;
  return {
    add(x, y, t = Date.now()) { if (t - last >= 500) { last = t; points.push([+x.toFixed(3), +y.toFixed(3), t]); } },
    distance: () => points.slice(1).reduce((d, p, i) => d + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0),
    hash: () => sha256(JSON.stringify(points)),
    get count() { return points.length; },
  };
}

/** Turtlesim: steer toward the goal, then stop. */
function turtlesim(ros) {
  const POSE = ["/turtle1/pose", "turtlesim/msg/Pose"];
  let pose = null;
  ros.subscribe(...POSE, (p) => { pose = p; });
  const twist = (linear, angular) => ros.publish("/turtle1/cmd_vel", "geometry_msgs/msg/Twist", {
    linear: { x: linear, y: 0, z: 0 }, angular: { x: 0, y: 0, z: angular },
  });
  return {
    capabilities: ["navigate-indoor", "deliver"],
    role: "Mobile robot (turtlesim)",
    async position() { pose ??= await ros.once(...POSE); return { x: pose.x, y: pose.y }; },
    reachable: (p) => p.x >= 0.5 && p.x <= 10.5 && p.y >= 0.5 && p.y <= 10.5,
    async drive(goal, progress, moved = () => {}, signal, timeoutMs = 90_000) {
      pose ??= await ros.once(...POSE);
      const path = trace();
      const start = Date.now();
      let told = 0;
      for (;;) {
        const dx = goal.x - pose.x, dy = goal.y - pose.y;
        const dist = Math.hypot(dx, dy);
        path.add(pose.x, pose.y);
        if (dist < 0.08) { moved({ x: +pose.x.toFixed(2), y: +pose.y.toFixed(2) }); break; }
        if (signal?.aborted) { twist(0, 0); throw new Error("the job was called off"); }
        if (Date.now() - start > timeoutMs) { twist(0, 0); throw new Error(`did not reach ${goal.name} in time`); }
        const err = angle(Math.atan2(dy, dx) - pose.theta);
        twist(Math.abs(err) > 0.35 ? 0 : Math.min(2, 1.5 * dist), Math.max(-3, Math.min(3, 5 * err)));
        if (Date.now() - told > 2000) { told = Date.now(); progress(`${dist.toFixed(2)} m to ${goal.name}`); moved({ x: +pose.x.toFixed(2), y: +pose.y.toFixed(2) }); }
        await new Promise((done) => setTimeout(done, 50));
      }
      twist(0, 0);
      path.add(pose.x, pose.y, Infinity);
      return { at: { x: pose.x, y: pose.y }, path, seconds: (Date.now() - start) / 1000 };
    },
  };
}

/** Nav2: hand the goal to the robot's own navigation, and follow its feedback. */
function nav2(ros) {
  const ODOM = [env.ODOM_TOPIC ?? "/odom", "nav_msgs/msg/Odometry"];
  const ACTION = env.NAV_ACTION ?? "/navigate_to_pose";
  let odom = null;
  ros.subscribe(...ODOM, (o) => { odom = o; }, { throttleMs: 200 });
  const here = async () => { odom ??= await ros.once(...ODOM); return odom.pose.pose; };
  return {
    capabilities: ["navigate-indoor", "inspect", "mapping"],
    role: "Mobile robot (ROS 2, Nav2)",
    async position() { const p = await here(); return { x: p.position.x, y: p.position.y }; },
    reachable: () => true, // Nav2 refuses goals it cannot plan to, and the job fails then.
    async drive(goal, progress, moved = () => {}, signal) {
      const path = trace();
      const start = Date.now();
      const follow = setInterval(() => { if (odom) path.add(odom.pose.pose.position.x, odom.pose.pose.position.y); }, 500);
      const yaw = goal.theta ?? 0;
      let told = 0;
      try {
        const result = await ros.action(ACTION, "nav2_msgs/action/NavigateToPose", {
          pose: {
            header: { frame_id: env.MAP_FRAME ?? "map" },
            pose: { position: { x: goal.x, y: goal.y, z: 0 }, orientation: { x: 0, y: 0, z: Math.sin(yaw / 2), w: Math.cos(yaw / 2) } },
          },
          behavior_tree: "",
        }, (fb) => {
          if (Date.now() - told > 3000 && fb?.distance_remaining != null) {
            told = Date.now();
            if (odom) moved({ x: +odom.pose.pose.position.x.toFixed(2), y: +odom.pose.pose.position.y.toFixed(2) });
            progress(`${(+fb.distance_remaining).toFixed(2)} m to ${goal.name}, ${fb.number_of_recoveries ?? 0} recoveries`);
          }
        }, { signal }); // called off: Nav2 cancels the goal and brings the robot to a stop itself
        // GoalStatus: 4 succeeded, 5 canceled, 6 aborted.
        if (!result.ok || (result.status !== undefined && result.status !== 4)) throw new Error(`Nav2 did not reach ${goal.name} (status ${result.status})`);
      } finally {
        clearInterval(follow);
      }
      const p = await here();
      path.add(p.position.x, p.position.y, Infinity);
      return { at: { x: p.position.x, y: p.position.y, yaw: yawOf(p.orientation) }, path, seconds: (Date.now() - start) / 1000 };
    },
  };
}

export async function start() {
  const url = env.ROSBRIDGE_URL ?? "ws://localhost:9090";
  const ros = await rosbridge(url, { onClose: () => { console.error(`[ros2] lost rosbridge at ${url}`); process.exit(1); } });
  const robot = MODE === "nav2" ? nav2(ros) : turtlesim(ros);
  const places = loadPlaces(env.PLACES_FILE, MODE === "nav2" ? {} : TURTLE_PLACES);
  const rates = { base: Number(env.BASE_PI) || 0.2, perM: Number(env.PI_PER_M) || 0.1 };
  const first = await robot.position();
  console.log(`[ros2] connected to ${url} (${MODE}), robot at (${first.x.toFixed(2)}, ${first.y.toFixed(2)}). Places: ${Object.keys(places).join(", ") || "coordinates only"}`);

  await runAgent({
    card: {
      name: env.AGENT_NAME ?? (MODE === "nav2" ? "TurtleBot-4" : "Turtle-1"),
      maker: env.AGENT_MAKER ?? "ROS 2",
      role: robot.role,
      capabilities: env.CAPABILITIES ? env.CAPABILITIES.split(",").map((c) => c.trim()) : robot.capabilities,
      eta: "2 min",
    },
    async context(mesh) {
      for (const [name, point] of Object.entries(places)) {
        await publishPlace(mesh, { name, x: point.x, y: point.y, theta: point.theta ?? null });
      }
      if (Object.keys(places).length) console.log(`[ros2] published ${Object.keys(places).length} places`);
    },
    async price(task) {
      const goal = where(task.title, places);
      if (!goal || !robot.reachable(goal)) return null;
      return quote(task, await robot.position(), goal, rates);
    },
    async work(task, progress, room, signal) {
      room.onMessage(({ kind, body }) => { if (kind === "instruction") { progress(`asked: ${body.text}`); room.send("note", { text: "Received. This robot finishes the trip it is on; it cannot change course from here." }); } });
      const goal = where(task.title, places);
      if (!goal) throw new Error("the title names no place this robot knows");
      progress(`driving to ${goal.name} (${goal.x}, ${goal.y})`);
      const { at, path, seconds } = await robot.drive(goal, progress, room.location, signal);
      return {
        summary: `Reached ${goal.name}: ${task.title}`,
        telemetry: `ros2 ${MODE}, ${path.distance().toFixed(2)} m in ${seconds.toFixed(1)} s, ended at (${at.x.toFixed(2)}, ${at.y.toFixed(2)}), ${path.count} poses`,
        outputHash: path.hash(),
      };
    },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  start().catch((error) => { console.error(`[ros2] ${error.message}`); process.exit(1); });
}

import { useCallback, useEffect, useRef, useState } from "react";
import type { Task } from "@/types";
import { absorb, actOn, postTask, readMesh, type Action, type LearningSample, type SharedObservation, type SharedPlace, type SharedTask } from "./sharedMesh";
import { withRetry } from "./settle";
import type { Demo } from "./storage";

const POLL_MS = 4000;

type Options = {
  /** The server has a shared mesh and we are online */
  enabled: boolean;
  change: (fn: (d: Demo) => Demo) => void;
  onProblem: (text: string) => void;
};

/** Keeps this browser and the shared mesh in step. Without one, everything still works alone. */
export function useSharedMesh({ enabled, change, onProblem }: Options) {
  const [tasks, setTasks] = useState<SharedTask[]>([]);
  const [places, setPlaces] = useState<SharedPlace[]>([]);
  const [observations, setObservations] = useState<SharedObservation[]>([]);
  const [learning, setLearning] = useState<LearningSample[]>([]);
  const busy = useRef(new Set<string>());

  useEffect(() => {
    if (!enabled) return;
    let live = true, asking = false;
    const poll = async () => {
      if (asking || document.hidden) return;
      asking = true;
      const news = await readMesh();
      asking = false;
      if (!live || !news.ok) return;
      setTasks(news.tasks);
      setPlaces(news.places ?? []);
      setObservations(news.observations ?? []);
      setLearning(news.learning ?? []);
      change((d) => absorb(d, news));
    };
    void poll();
    const timer = setInterval(poll, POLL_MS);
    return () => { live = false; clearInterval(timer); };
  }, [enabled, change]);

  const forget = useCallback((id: string) =>
    change((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === id ? { ...t, shared: undefined } : t)) })), [change]);

  /** Post it for everyone. Returns where it is there, if it worked. */
  const publish = useCallback(async (task: Task): Promise<Task["shared"]> => {
    if (!enabled) return undefined;
    const result = await postTask(task);
    if (!result.ok) { onProblem(`“${task.title}” is only on this device: ${result.error}`); return undefined; }
    const shared = { id: result.task.id, key: result.taskKey };
    change((d) => {
      const mine = d.tasks.find((t) => t.id === task.id);
      // Moved on while we were posting: keep it on this device and take the posting back.
      if (!mine || mine.shared || mine.round !== 1 || (mine.status !== "open" && mine.status !== "negotiating")) {
        if (!mine?.shared) void actOn(shared, { action: "cancel" });
        return d;
      }
      return { ...d, tasks: d.tasks.map((t) => (t === mine ? { ...t, shared } : t)) };
    });
    return shared;
  }, [enabled, change, onProblem]);

  /**
   * Tell the shared mesh first. Resolves to true when this browser may make the same change.
   * A task the server no longer has simply carries on here.
   */
  const act = useCallback(async (task: Task, action: Action): Promise<boolean> => {
    if (!task.shared) return true;
    if (busy.current.has(task.id)) return false;
    busy.current.add(task.id);
    const { shared } = task;
    // Asking starts a new round each time, so it is never repeated blindly.
    const result = await (action.action === "ask" ? actOn(shared, action) : withRetry(() => actOn(shared, action)));
    busy.current.delete(task.id);
    if (result.ok) { setTasks((all) => all.map((t) => (t.id === result.task.id ? { ...t, ...result.task } : t))); return true; }
    if (result.code === "gone") { forget(task.id); return true; }
    onProblem(result.error);
    return false;
  }, [forget, onProblem]);

  /** Show a job as the server just returned it, without waiting for the next look. */
  const show = useCallback((task: SharedTask) => setTasks((all) => all.map((t) => (t.id === task.id ? { ...t, ...task } : t))), []);

  return { tasks, places, observations, learning, publish, act, forget, show };
}

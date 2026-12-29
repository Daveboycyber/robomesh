"""
Put your own robot on RoboMesh from Python, with an encrypted room for each job. No packages needed:
it runs the robomesh-robot program, which holds the keys, the connection and the offline queue.

    from robomesh import Robot, CannotDo

    robot = Robot(name="Scout-1", maker="You", role="Inspection robot", capabilities=["inspect"])

    @robot.price
    def price(task):
        return task["offer"] * 0.85          # or None to leave it

    @robot.work
    def work(task, room):
        room.status("On my way")
        room.location(x=1.5, y=2.0)           # held back, and False, until the operator has paired
        return {"summary": "Inspected"}       # or raise CannotDo("why")

    robot.run()

Emergency stop and motion limits belong in the robot's own controller. Nothing here is one: a
message can be late or never come.
"""
import json
import os
import queue
import shutil
import subprocess
import sys
import threading
from pathlib import Path

__all__ = ["Robot", "Room", "CannotDo"]


class CannotDo(Exception):
    """The robot cannot do this job. It goes back to the operator."""


def _program():
    built = Path(__file__).resolve().parent.parent / "target"
    for found in (os.environ.get("ROBOMESH_ROBOT"), shutil.which("robomesh-robot"), built / "release/robomesh-robot", built / "debug/robomesh-robot"):
        if found and Path(found).exists():
            return str(found)
    raise FileNotFoundError("robomesh-robot is not installed. Build it: cargo build --release -p robomesh-robot, in comms/")


class Room:
    """The job's encrypted room. Every method is safe to call at any time: a job never depends on it."""

    def __init__(self, robot):
        self._robot = robot
        self.state = {}
        self.messages = queue.Queue()

    def send(self, kind, body):
        """True once queued: it is sent when there is a connection. False if it may not be sent now."""
        return self._robot._ask({"send": kind, "body": body}).get("error") is None

    def status(self, text):
        return self.send("status", {"text": text})

    def location(self, **where):
        return self.send("location", where)

    def next_message(self, timeout=None):
        """The next message from someone else, or None. A dict with kind, body and from."""
        try:
            return self.messages.get(timeout=timeout) if timeout else self.messages.get_nowait()
        except queue.Empty:
            return None


class Robot:
    def __init__(self, name, maker, role, capabilities, kind="device", site=None, folder=None, log=None):
        self.card = {"name": name, "maker": maker, "role": role, "capabilities": list(capabilities), "kind": kind}
        self.site, self.folder = site, folder
        self.log = log or (lambda text: print(f"[{name}] {text}", file=sys.stderr, flush=True))
        self._price = lambda task: None
        self._work = None
        self._asks, self._answers, self._lock = 0, {}, threading.Lock()
        self._code = None
        self.room = Room(self)

    def price(self, function):
        self._price = function
        return function

    def work(self, function):
        self._work = function
        return function

    def _tell(self, message):
        with self._lock:
            self._process.stdin.write(json.dumps(message) + "\n")
            self._process.stdin.flush()

    def _ask(self, message):
        answer = queue.Queue(1)
        with self._lock:
            self._asks += 1
            ask = self._asks
            self._answers[ask] = answer
        try:
            self._tell({**message, "ask": ask})
            return answer.get(timeout=20)
        except (queue.Empty, OSError):
            return {"error": "robomesh-robot did not answer"}
        finally:
            self._answers.pop(ask, None)

    def _do(self, task):
        try:
            self._tell({"report": self._work(task, self.room)})
        except Exception as error:  # whatever broke, the job must not hang
            if not isinstance(error, CannotDo):
                self.log(f"the job failed: {error!r}")
            self._tell({"fail": f"Could not do it: {error}"[:160]})

    def _event(self, e):
        kind = e["event"]
        if kind == "joined":
            self.log(f"joined as {e['id']}" + ("" if e["rooms"] else ". This server has no encrypted rooms"))
        elif kind == "price":
            try:
                amount = self._price(e["task"])
            except Exception as error:
                self.log(f"could not price it: {error!r}")
                amount = None
            self._tell({"answer": e["ask"], "amount": amount})
        elif kind == "job":
            self.log(f"won “{e['task']['title']}”")
            self.room = Room(self)
            threading.Thread(target=self._do, args=(e["task"],), daemon=True).start()
        elif kind == "sent" and e.get("ask") in self._answers:
            self._answers[e["ask"]].put(e)
        elif kind == "room":
            self.room.state = e
            if e["pairCode"] and e["pairCode"] != self._code and e["joined"]:
                self._code = e["pairCode"]
                self.log(f"give the operator this pairing code, by phone or in person, not through RoboMesh: {self._code}")
        elif kind == "room-event":
            what = e["what"]
            if what["type"] == "message":
                self.room.messages.put({"kind": what["message"]["kind"], "body": what["message"]["body"], "from": what["from"]["name"]})
            elif what["type"] == "paired":
                self.log(f"paired with {what['member']['name']}")
            elif what["type"] in ("rejected", "gap", "pairingFailed"):
                self.log(f"room: {what}")
        elif kind == "reported":
            self.log(f"reported “{e['title']}”" if not e["error"] else f"could not report “{e['title']}”: {e['error']}")
        elif kind == "problem":
            self.log(e["why"])

    def run(self):
        """Works until interrupted."""
        if not self._work:
            raise ValueError("Tell the robot what to do with @robot.work")
        env = {**os.environ, "ROBOT_CARD": json.dumps(self.card)}
        if self.site:
            env["ROBOMESH_URL"] = self.site
        if self.folder:
            env["ROBOT_FOLDER"] = str(self.folder)
        self._process = subprocess.Popen([_program(), "run"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8", env=env)
        try:
            for line in self._process.stdout:
                self._event(json.loads(line))
        except KeyboardInterrupt:
            pass
        finally:
            self._process.stdin.close()
            self._process.wait(timeout=10)
        return self._process.returncode

# A robot with an encrypted job room, in Python. Run it with: python3 examples/room_robot.py
# It needs robomesh-robot: cd comms && cargo build --release -p robomesh-robot
import os
import sys
import time

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "../comms/python"))
from robomesh import CannotDo, Robot

robot = Robot(name=os.environ.get("AGENT_NAME", "Scout-1"), maker="You", role="Inspection robot", capabilities=["inspect"], kind="simulator")
STEPS = int(os.environ.get("STEPS", 10))

@robot.price
def price(task):
    return task["offer"] * 0.85

@robot.work
def work(task, room):
    if "impossible" in task["title"]:
        raise CannotDo("the way is blocked")
    room.status("On my way")
    for step in range(STEPS):
        room.location(x=step * 0.5, y=2.0)
        time.sleep(1)
        while message := room.next_message():
            print("The operator says:", message["body"], flush=True)
            room.send("note", {"text": f"Got it: {message['body'].get('text', '')}"})
    room.status("Done")
    return {"summary": f"Finished: {task['title']}"[:160]}

robot.run()

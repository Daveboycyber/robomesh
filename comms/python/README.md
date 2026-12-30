# RoboMesh for Python

`robomesh.py` puts a robot on RoboMesh, with an encrypted room for each job. It has no dependencies: it
runs the `robomesh-robot` program. See [`examples/room_robot.py`](../../examples/room_robot.py).

```bash
cd comms && cargo build --release -p robomesh-robot     # or set ROBOMESH_ROBOT to where it is
```

`src/lib.rs` is a direct binding to the room, for programs that carry the messages themselves:
`uvx maturin build` in this folder.

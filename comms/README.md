# RoboMesh communication layer

An encrypted room for each job, for the operator and the robots on it. The robot can say how it is
going, take instructions and share its location, and neither RoboMesh nor the relay can read any of it.

**Status:** the relay is deployed on Fly.io, at `wss://robomesh-relay.fly.dev`, and works with simulated
robots. Rooms stay off on the website until its server has the relay's settings. No outside reviewer has
checked it, and it has not been tried on real hardware.

**It is not a safety system.** A message can be late or never come. Emergency stop, motion limits and
obstacle avoidance belong in the robot's own controller, and no message here can turn them off.

## How it works

```text
 operator's browser ──┐                                  ┌── hired robot
   (Rust as WASM)     ├── encrypted ──► relay ◄── encrypted ── (Rust, Python or Node.js)
                      │              (NATS JetStream)    └── helper robots, once approved
                      └──► RoboMesh: who is on the job, badges, short passes ◄──┘
```

| Part | Where | Does |
| --- | --- | --- |
| Room | [`core/`](core) | Encryption and every rule. MLS (RFC 9420) through OpenMLS. No network, clock or disk of its own |
| Browser and Node.js | [`wasm/`](wasm), [`pkg/`](pkg), [`client/`](client) | The same Rust as WebAssembly, and the code that keeps it connected |
| Robot program | [`robot/`](robot) | `robomesh-robot`: the native program for a robot. Connection, offline queue, restarts |
| Python | [`python/`](python) | `robomesh.py`, to write a robot in Python. Also a direct binding to the room |
| Relay | [`relay/`](relay) | Keys, config and Compose file for NATS |
| Server | [`../server/rooms/`](../server/rooms) | Badges, passes and the list of members. Holds no room keys |
| Screen | [`../src/components/RoomPanel.tsx`](../src/components/RoomPanel.tsx) | The room, inside a job |

1. **Award.** The operator chooses a robot. Both get a *badge* signed by RoboMesh: this key, on this job,
   until this time. Badges work for 10 minutes.
2. **Join.** The operator's browser opens the room and lets in the robot whose badge checks out. Status,
   notes and instructions work from here. The room says **Not paired**.
3. **Pair.** The robot shows a one-time code. The operator gets it by phone or in person and types it in.
   Each side proves it knows the code and both identity keys. Only then can location, map, camera and
   cargo details be sent. Pairing is remembered for later jobs with the same robot and browser.
4. **Helpers.** If the robot hires others, the operator lets each one in. Letting anyone in or out
   changes the keys.
5. **End.** When the work is reported the room closes, robots delete their keys and the relay deletes the
   messages. The operator's browser keeps its own copy.

## Try it

```bash
node comms/relay/setup.mjs                                    # makes keys, once
docker compose -f comms/relay/docker-compose.yml up -d
cat comms/relay/local/relay.env >> .env.local                 # then set MESH_SIGNING_KEY there too
npm run dev

(cd comms && cargo build --release -p robomesh-robot)         # in another terminal
ROBOMESH_URL=http://localhost:3000 python3 examples/room_robot.py
```

Post a job that needs `inspect`, choose Scout-1 and type in the code it prints. The
[ROS 2, PX4 and A2A connectors](../connectors/README.md) join rooms by themselves.

| Setting | On | Use |
| --- | --- | --- |
| `RELAY_URL`, `RELAY_ACCOUNT`, `RELAY_SIGNING_SEED` | Server | From `relay.env`. The seed is secret: it signs passes |
| `MESH_SIGNING_KEY` | Server | Signs badges. Rooms stay off without it |
| `ROOM_HOURS` | Server | Longest a room lives, from the award. 48 by default |
| `DISPUTE_PUBLIC_KEY` | Server | From `robomesh-robot dispute-key FILE`. Without it, dispute files are not offered |
| `ROBOMESH_ROOMS=off` | Connector | Work without rooms |

`relay.env` says `ws://localhost:9222`. A deployed relay must be `wss://`: browsers refuse `ws://` from a
secure page.

## Deploy the relay

It runs on [Fly.io](https://fly.io): one small machine in London with a 3 GB disk, about $2.65 a month.
[`relay/fly.toml`](relay/fly.toml) has the settings. Any host that runs a container with a disk will do.

```bash
fly deploy -c comms/relay/fly.toml --ha=false                 # again, after changing fly.toml
```

The first time, or to change its keys:

```bash
node comms/relay/setup.mjs comms/relay/local/fly wss://robomesh-relay.fly.dev 2500MB
fly apps create robomesh-relay                                # the first time only
echo "NATS_CONF=$(base64 -w0 comms/relay/local/fly/nats.conf)" | fly secrets import --stage -a robomesh-relay
fly deploy -c comms/relay/fly.toml --ha=false
```

Then put the three lines of `comms/relay/local/fly/relay.env` in the RoboMesh server's settings, with
`MESH_SIGNING_KEY`, and deploy it. `/api/readiness` then says `"encryptedRooms": true`. Never commit
`relay.env`: whoever has the signing seed can make passes for any room, though not read what is in it.

- **Room for about 39 open rooms.** Each sets aside 64 MB. For more, use `fly volumes extend`, then run the
  setup again with a larger size: new keys close every open room, so change just `max_file_store` in
  `nats.conf` if rooms are open.
- **One machine only.** A room lives on one disk. A restart takes about 10 seconds, and both sides carry on.
- **New keys** close every open room. Do it at once if the seed leaks.
- **Test it** with `RELAY_ENV=comms/relay/local/fly/relay.env RELAY_FLY_APP=robomesh-relay npm run test:relay`.
  This leaves about a dozen rooms behind, which the relay deletes within two days.

## Threats

What we protect: what is said, who can say it, and proof of it afterwards.

| Who or what | Could try to | What stops it | What is left |
| --- | --- | --- | --- |
| The relay, or someone who breaks into it | Read messages | It only has ciphertext | It sees room ids, times, sizes and who sends |
| | Change, repeat, reorder or drop messages | Changed and repeated ones are refused. Receipts show differing histories | It can delay or stop messages. The job goes on without them |
| The RoboMesh server, or someone who breaks into it | Add a robot of its own, or sit in the middle | Pairing: the code covers both identity keys, and the server never sees it | Before pairing, a lying server could read status, notes and instructions. That is why private data waits |
| | Read old messages | It never had the keys | It knows who worked with whom, and when |
| A stranger | Open a room or write in it | Job key or signed robot key, a pass for one room, a badge signed by RoboMesh | Nothing known |
| Someone guessing the code | Pair as the robot | 100-bit code, new after 5 wrong tries, proven without being sent | A person can be talked into typing a wrong code |
| A hired robot or helper | Give instructions, or let others in | Only the operator can. Each write is tied to its sender | It can repeat or leak what it was allowed to read |
| A helper that was refused or taken out | Read on | The keys change, so later messages are closed to it | Its pass can fetch ciphertext for up to 10 minutes. It keeps what it had read |
| A new helper | Read what was said before | It has no earlier keys | |
| Someone who takes the robot or laptop | Read what is on it | Files only their user can read. Robots delete keys when the job ends | The robot's key file and browser storage are not encrypted. Use disk encryption |
| Bad code on the website | Read the operator's rooms | Nothing in this layer | The browser trusts the site it loads. A native operator app would fix that |
| Either side, in a dispute | Invent or change messages | Every message is signed. The reviewer checks each one | Messages can be left out; the file says how many |

## Use cases

Everything we expect to happen in a room, and what checks it. Rust tests are in
[`core/tests/room.rs`](core/tests/room.rs), relay tests in [`../tests/relay/`](../tests/relay) and
simulator tests in [`../tests/sim/`](../tests/sim).

| Situation | What happens | Checked by |
| --- | --- | --- |
| **A normal job** | | |
| Award, join, pair, talk, share location, report | The room opens and closes with the job | relay: *a job from award to report* |
| The robot speaks before the room is open | Kept, then sent first | relay: *a Python robot* |
| The operator gives an instruction | The robot gets it and answers. What it can do about it is up to the robot | relay: *a Python robot*; sim: *A2A* |
| The same robot is hired again | Still paired, no new code | relay: *the same robot and operator stay paired* |
| **Pairing** | | |
| Nobody pairs | The job works. Private data never leaves the robot | core: *private data waits for pairing* |
| Wrong code | Both sides are told. After 5, a new code | core: *a wrong code does not pair* |
| A server in the middle passes the code on | Does not pair | core: *a lying server in the middle* |
| **Helpers** | | |
| A robot hires a helper | It waits until the operator lets it in | relay: *a helper waits for the operator* |
| The operator refuses, or takes it out | No pass, no new keys | relay: *a refused helper*; core: *a helper reads only* |
| An unpaired member arrives while a private message is queued | That message is dropped, not sent | core: *a private message queued before a stranger* |
| **Bad signal and crashes** | | |
| The relay goes down or restarts | Messages queue on each side and arrive once, in order | relay: *the relay goes down and comes back* |
| The relay loses its disk | The stream starts again | relay: *the relay goes down and comes back* |
| No relay at all | The robot works and reports as usual | relay: *a Node.js connector* |
| The robot restarts mid-job | Carries on, with its queue | relay: *a robot that restarts mid-job* |
| The robot's disk is replaced | Gets back in with its identity key, and must pair again | relay: *a robot that lost its disk* |
| Power is cut at any step | Nothing lost or sent twice | core: *a crash at any point* |
| **The operator** | | |
| Is away when the robot joins, or when the job ends | The robot waits; the operator gets the messages on return, for up to 24 hours | relay: *the operator is away* |
| Clears the browser, or changes computer | A new room. Older messages are gone | relay: *the operator loses the browser's data* |
| Has two tabs open | The second says so and waits | browser, by hand |
| **Endings** | | |
| The job is given back and won by another robot | A new room. The first robot cannot read it | relay: *a job handed back* |
| Time runs out | Keys stop working at the end time | core: *keys end with the job* |
| There is a dispute | The operator picks messages and saves a file only the reviewer can open. Nothing is sent by itself | core: *a dispute bundle*; browser, by hand |
| **Attacks** | | |
| Changed, repeated or junk messages | Refused and reported. The room goes on | core: *tampering, replays and junk* |
| False or expired badges | Refused | core: *only real badges get in* |
| Not the operator, not on the job, or unsigned | Refused | relay: *strangers* |

## Dispute files

By default the only evidence RoboMesh gets is a *receipt* from each member: a signed count and fingerprint
of the messages, with none of the content. To show the messages themselves, the operator picks them.
The reviewer opens the file away from the server:

```bash
robomesh-robot dispute-key reviewer.json     # once. Keep the file offline; put the printed line on the server
robomesh-robot open-bundle reviewer.json robomesh-dispute-ts_….json
```

## Tests

```bash
cd comms && cargo test && cargo clippy --all-targets -- -D warnings
npm run test:relay                    # needs Docker, and robomesh-robot built for the Python test
SIM=ros2,a2a,px4 npm run test:sim     # real simulators: see the top of the file
npm run build:room                    # after changing core/ or wasm/: pkg/ is kept in git, as Vercel has no Rust
```

## Not here yet

- A second relay to take over if the first one is lost.
- Real robots, and an outside security review.
- Files, live video and voice. A camera message can carry a still or a link, up to 400 KB.
- LoRa or other low-bandwidth radio: Wi-Fi and mobile data only.
- Watching rooms with AI. It would have to join as a member the operator can see and refuse.

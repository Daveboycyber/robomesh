//! One robot's connection to one room. Like comms/client/link.mjs: it only moves bytes, reads the
//! relay's stream by number, saves before it publishes, and starts again after any failure.

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Result, anyhow, bail};
use async_nats::{Client, HeaderMap, connection::State};
use futures_util::StreamExt;
use robomesh_room::{Badge, Config, Error, Event, Kind, Room, View};
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};
use tokio::time::{Instant, sleep, sleep_until, timeout};

use crate::mesh::{Mesh, Refusal, now, write_private};

const REQUEST: Duration = Duration::from_secs(5);
const IDLE: Duration = Duration::from_secs(5);
const POLL: Duration = Duration::from_secs(3);

pub enum Command {
    Send {
        kind: String,
        body: Value,
        done: oneshot::Sender<Result<String, String>>,
    },
    /// Send what is left, sign a receipt, delete the keys.
    Finish { done: oneshot::Sender<()> },
}

/// Why a session ended.
enum End {
    /// Get a new pass and go on
    Again,
    Finished,
    Closed(String),
}

pub struct Link {
    mesh: Mesh,
    task: String,
    folder: PathBuf,
    commands: mpsc::Receiver<Command>,
    events: mpsc::UnboundedSender<Value>,
    room: Option<Room>,
    badge_until: i64,
    lost: bool,
    finish: Option<(oneshot::Sender<()>, Instant)>,
    told: String,
    /// Said before the room was open
    early: Vec<(Kind, String)>,
}

pub fn start(
    mesh: Mesh,
    task: String,
    folder: PathBuf,
    events: mpsc::UnboundedSender<Value>,
) -> mpsc::Sender<Command> {
    let (send, commands) = mpsc::channel(64);
    let link = Link {
        mesh,
        task,
        folder,
        commands,
        events,
        room: None,
        badge_until: 0,
        lost: false,
        finish: None,
        told: String::new(),
        early: vec![],
    };
    tokio::spawn(link.run());
    send
}

impl Link {
    fn file(&self) -> PathBuf {
        self.folder.join(format!("{}.room.json", self.task))
    }
    fn pairs_file(&self) -> PathBuf {
        self.folder.join("paired.room.json")
    }
    fn pairs(&self) -> BTreeSet<String> {
        fs::read(self.pairs_file())
            .ok()
            .and_then(|b| serde_json::from_slice(&b).ok())
            .unwrap_or_default()
    }
    fn seed(&self) -> [u8; 32] {
        self.mesh.key.to_bytes()
    }
    fn room(&mut self) -> Result<&mut Room> {
        self.room
            .as_mut()
            .ok_or_else(|| anyhow!("The room is not open yet."))
    }
    fn view(&self) -> Option<View> {
        self.room.as_ref().map(Room::view)
    }
    fn save(&self) -> Result<()> {
        self.room
            .as_ref()
            .map_or(Ok(()), |room| write_private(&self.file(), &room.save()?))
    }

    /// Tell the robot's own code how the room stands, when that changed.
    fn tell(&mut self, status: &str, why: Option<&str>) {
        let view = self.view();
        let state = json!({
            "event": "room", "task": self.task, "status": status, "why": why,
            "joined": view.as_ref().is_some_and(|v| v.joined),
            "privateBlocked": view.as_ref().and_then(|v| v.private_blocked.clone()),
            "pairCode": view.as_ref().filter(|v| v.members.iter().any(|m| !m.me && !m.paired)).and_then(|v| v.pair_code.clone()),
        });
        let text = state.to_string();
        if text != self.told {
            self.told = text;
            let _ = self.events.send(state);
        }
    }

    async fn run(mut self) {
        let mut failures = 0u32;
        loop {
            let end = match self.session().await {
                Ok(end) => {
                    failures = 0;
                    end
                }
                Err(error) => match (
                    error.downcast_ref::<Error>(),
                    error.downcast_ref::<Refusal>(),
                ) {
                    (Some(Error::Closed(why)), _) => End::Closed(why.clone()),
                    (_, Some(r))
                        if (r.code == "conflict" && !r.retry)
                            || r.code == "forbidden"
                            || r.code == "gone" =>
                    {
                        End::Closed(r.message.clone())
                    }
                    (_, refusal) => {
                        failures += 1;
                        let status = if refusal.is_some_and(|r| r.code == "conflict") {
                            "waiting"
                        } else {
                            "offline"
                        };
                        self.tell(status, Some(&error.to_string()));
                        self.wait(Duration::from_millis(500 << failures.min(5)))
                            .await;
                        End::Again
                    }
                },
            };
            let done = self.finish.as_ref().is_some_and(|(_, by)| {
                Instant::now() >= *by || self.view().is_none_or(|v| v.queued == 0)
            });
            match end {
                End::Closed(why) => return self.close(&why).await,
                End::Finished => return self.close("the job is over.").await,
                End::Again if done => return self.close("the job is over.").await,
                End::Again => {}
            }
        }
    }

    /// Wait, still taking messages to queue. Ends early when there is something to do.
    async fn wait(&mut self, time: Duration) {
        let end = Instant::now() + time;
        tokio::select! {
            command = self.commands.recv() => self.take_command(command),
            () = sleep_until(end) => return,
        }
        // Offline, a queued message is no reason to try sooner.
        while self.finish.is_none() && Instant::now() < end {
            tokio::select! {
                command = self.commands.recv() => self.take_command(command),
                () = sleep_until(end) => {}
            }
        }
    }
    fn take_command(&mut self, command: Option<Command>) {
        match command {
            Some(Command::Send { kind, body, done }) => {
                let sent = (|| -> Result<String> {
                    let kind = Kind::parse(&kind)?;
                    // A robot sets off before it has reached RoboMesh. Keep what it says.
                    if self.room.is_none()
                        && matches!(kind, Kind::Instruction | Kind::Status | Kind::Note)
                    {
                        self.early.push((kind, body.to_string()));
                        return Ok(String::new());
                    }
                    let id = self.room()?.send(kind, &body.to_string(), now())?;
                    self.save()?;
                    Ok(id)
                })();
                let _ = done.send(sent.map_err(|e| e.to_string()));
            }
            Some(Command::Finish { done }) => {
                self.finish = Some((done, Instant::now() + Duration::from_secs(10)))
            }
            // The robot's own code is gone. Leave the room as it is, for after a restart.
            None => self.finish = Some((oneshot::channel().0, Instant::now())),
        }
    }

    async fn ask(&self, nats_key: &str) -> Result<Value> {
        let mut input = json!({ "natsKey": nats_key });
        if let Some(package) = self.room.as_ref().and_then(Room::key_package) {
            input["keyPackage"] = json!(package);
        }
        self.mesh
            .call("POST", &format!("/rooms/{}/robot", self.task), Some(&input))
            .await
    }

    /// Make our room match the one RoboMesh has: from the file, or new.
    fn adopt(&mut self, answer: &Value) -> Result<()> {
        if matches!(answer["state"].as_str(), Some("refused" | "out")) {
            bail!(Error::Closed(
                "the operator did not let this robot in.".into()
            ));
        }
        let id = answer["room"]["id"].as_str().unwrap_or_default();
        let badge: Badge = serde_json::from_value(answer["badge"].clone())?;
        if self.room.as_ref().is_some_and(|r| r.id() != id) {
            self.room = None;
        }
        if self.room.is_none() {
            let saved = fs::read(self.file())
                .ok()
                .and_then(|b| Room::restore(&b, self.seed()).ok())
                .filter(|r| r.id() == id);
            let mesh_key = answer["meshKey"].as_str().unwrap_or_default().into();
            self.room = Some(match saved {
                Some(room) => room,
                None => Room::open(
                    Config {
                        mesh_key,
                        badge: badge.clone(),
                        paired: self.pairs(),
                    },
                    self.seed(),
                    now(),
                )?,
            });
            self.badge_until = badge.join_by;
            for (kind, body) in std::mem::take(&mut self.early) {
                self.room()?.send(kind, &body, now())?;
            }
            self.save()?;
        }
        let waiting = self.view().is_some_and(|v| !v.joined && v.closed.is_none());
        if self.lost
            || (waiting && self.badge_until - now() < 60_000 && badge.join_by > self.badge_until)
        {
            self.badge_until = badge.join_by;
            self.room()?.rejoin(badge, now())?;
            self.lost = false;
            self.save()?;
        }
        Ok(())
    }

    async fn session(&mut self) -> Result<End> {
        let user = nkeys::KeyPair::new_user();
        let mut answer = self.ask(&user.public_key()).await?;
        self.adopt(&answer)?;
        if self.room()?.key_package().is_some() {
            answer = self.ask(&user.public_key()).await?;
            self.adopt(&answer)?;
        }
        let relay = answer["relay"].clone();
        let Some(jwt) = relay["jwt"].as_str() else {
            self.tell(
                "waiting",
                Some("Waiting for the operator to let this robot in."),
            );
            self.wait(POLL).await;
            return Ok(End::Again);
        };
        let field = |name: &str| relay[name].as_str().unwrap_or_default().to_string();
        let user = std::sync::Arc::new(user);
        let client = async_nats::ConnectOptions::with_jwt(jwt.into(), move |nonce| {
            let user = user.clone();
            async move { user.sign(&nonce).map_err(async_nats::AuthError::new) }
        })
        .custom_inbox_prefix(field("inbox"))
        .connection_timeout(REQUEST)
        .request_timeout(Some(REQUEST))
        .ping_interval(Duration::from_secs(20))
        .max_reconnects(1)
        .connect(field("url"))
        .await
        .map_err(|e| anyhow!("The relay did not let us in: {e}"))?;
        // Passes last minutes. Leave well before the end and come back with a new one.
        let left = (relay["expires"].as_i64().unwrap_or(0) - now()).max(0) as u64;
        let renew =
            Instant::now() + Duration::from_millis(left.saturating_sub(90_000).max(left / 2));
        let end = self.connected(&client, &field("stream"), renew).await;
        let _ = client.drain().await;
        end
    }

    async fn connected(&mut self, client: &Client, stream: &str, renew: Instant) -> Result<End> {
        let all = format!("room.{}.>", self.room()?.id());
        let mut live = client.subscribe(all.clone()).await?;
        let latest = fetch(client, stream, json!({ "last_by_subj": all }))
            .await?
            .map_or(0, |i| i.0);
        self.room()?.relay_at(latest);
        loop {
            self.pump(client, stream, &all).await?;
            self.tell("online", None);
            if self.finish.is_some() {
                return Ok(End::Finished); // the pump sent everything
            }
            if Instant::now() >= renew {
                return Ok(End::Again);
            }
            if client.connection_state() != State::Connected {
                bail!("The connection to the relay was lost.");
            }
            tokio::select! {
                command = self.commands.recv() => self.take_command(command),
                hint = live.next() => if hint.is_none() { bail!("The connection to the relay was lost.") },
                () = sleep(IDLE) => {}
                () = sleep_until(renew) => {}
            }
        }
    }

    /// Read everything new, then send everything queued, one at a time. When ours lands right after the
    /// last one we read, there is nothing to read in between: one round trip for each message, not three.
    async fn pump(&mut self, client: &Client, stream: &str, all: &str) -> Result<()> {
        let (mut unseen, mut read) = (0, true);
        loop {
            let last = self.room()?.view().last_seq;
            if read
                && let Some((seq, subject, data)) = fetch(
                    client,
                    stream,
                    json!({ "seq": last + 1, "next_by_subj": all }),
                )
                .await?
            {
                unseen = 0;
                let events = self.room()?.receive(seq, &subject, &data, now())?;
                self.take(events)?;
                continue;
            }
            let next = self.room()?.next(now())?;
            let events = self.room()?.take_events();
            self.take(events)?;
            let Some(out) = next else {
                if read {
                    return Ok(());
                }
                read = true; // others may have written meanwhile
                continue;
            };
            if unseen > 20 {
                bail!("The relay took a message but does not show it.");
            }
            sleep(Duration::from_millis(20 * unseen)).await; // stored, but not readable yet
            unseen += 1;
            self.save()?; // before publishing: a key must never be used for two different messages
            let mut headers = HeaderMap::new();
            headers.insert("Nats-Msg-Id", out.msg_id.as_str());
            let reply = client
                .request_with_headers(out.subject.clone(), headers, out.data.clone().into())
                .await?;
            let ack: Value = serde_json::from_slice(&reply.payload)?;
            if let Some(problem) = ack["error"]["description"].as_str() {
                bail!("The relay refused a message: {problem}");
            }
            let (seq, again) = (ack["seq"].as_u64().unwrap_or(0), ack["duplicate"] == true);
            if !again && seq <= last {
                self.room()?.relay_at(0); // the relay lost its disk and started again
            }
            read = again || seq != last + 1;
            if !read {
                unseen = 0;
                let events = self.room()?.receive(seq, &out.subject, &out.data, now())?;
                self.take(events)?;
            }
        }
    }

    fn take(&mut self, events: Vec<Event>) -> Result<()> {
        if events.is_empty() {
            return Ok(());
        }
        self.save()?;
        for event in &events {
            if let (Event::Paired { .. }, Some(view)) = (event, self.view()) {
                let mut all = self.pairs();
                all.extend(view.paired);
                write_private(&self.pairs_file(), &serde_json::to_vec(&all)?)?;
            }
            let mut told = serde_json::to_value(event)?;
            // The body travels as text because it is signed as text. Hand it over as data.
            if let Some(body) = told["message"]["body"].as_str() {
                told["message"]["body"] = serde_json::from_str(body).unwrap_or(Value::Null);
            }
            let _ = self
                .events
                .send(json!({ "event": "room-event", "task": self.task, "what": told }));
        }
        if events.contains(&Event::Removed) {
            bail!(Error::Closed(
                "the operator took this robot out of it.".into()
            ));
        }
        if events.contains(&Event::Lost) {
            self.lost = true;
            bail!(Refusal {
                message: "Joining the room again.".into(),
                code: "conflict".into(),
                retry: true
            });
        }
        Ok(())
    }

    async fn close(mut self, why: &str) {
        let abandoned = self
            .finish
            .as_ref()
            .is_some_and(|(done, _)| done.is_closed());
        if !abandoned {
            if let Some(room) = &mut self.room {
                if let (false, Ok(receipt)) = (room.view().messages.is_empty(), room.receipt(now()))
                {
                    let _ = self
                        .mesh
                        .call(
                            "POST",
                            &format!("/rooms/{}/receipts", self.task),
                            Some(&json!(receipt)),
                        )
                        .await;
                }
                room.close(why, false);
            }
            let _ = fs::remove_file(self.file());
        }
        self.tell("closed", Some(why));
        if let Some((done, _)) = self.finish.take() {
            let _ = done.send(());
            return;
        }
        // Closed from outside: answer whoever still has something to say.
        while let Some(command) = self.commands.recv().await {
            match command {
                Command::Send { done, .. } => {
                    drop(done.send(Err(format!("This room is closed: {why}"))))
                }
                Command::Finish { done } => {
                    let _ = done.send(());
                    return;
                }
            }
        }
    }
}

/// One item from the stream: its number, subject and text.
async fn fetch(
    client: &Client,
    stream: &str,
    query: Value,
) -> Result<Option<(u64, String, String)>> {
    let request = client.request(
        format!("$JS.API.DIRECT.GET.{stream}"),
        query.to_string().into(),
    );
    let reply = timeout(REQUEST, request).await??;
    if let Some(status) = reply.status {
        if status.as_u16() == 404 {
            return Ok(None);
        }
        bail!(
            "The relay answered {status} {}",
            reply.description.unwrap_or_default()
        );
    }
    let header = |name: &str| {
        reply
            .headers
            .as_ref()
            .and_then(|h| h.get(name))
            .map(|v| v.as_str().to_string())
    };
    match (
        header("Nats-Sequence").and_then(|s| s.parse().ok()),
        header("Nats-Subject"),
    ) {
        (Some(seq), Some(subject)) => Ok(Some((
            seq,
            subject,
            String::from_utf8_lossy(&reply.payload).into_owned(),
        ))),
        _ => bail!("The relay sent something unreadable."),
    }
}

#[cfg(test)]
mod tests {
    use std::net::TcpListener;

    /// A deployed relay is wss://. Two TLS libraries in the build once made that panic, while every
    /// test used ws://. Here the other end hangs up: an error is right, a panic is not.
    #[tokio::test]
    async fn a_wss_relay_can_be_dialled() {
        let relay = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("wss://{}", relay.local_addr().unwrap());
        std::thread::spawn(move || drop(relay.accept()));
        assert!(async_nats::connect(url).await.is_err());
    }
}

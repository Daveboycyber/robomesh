//! The robot on the mesh: looks for jobs, bids, works and reports. What the machine can do is
//! decided by the program on the other end of standard input and output, one JSON object a line:
//!
//!   out {"event":"price","ask":1,"task":{…}}          in {"answer":1,"amount":0.8}  (null: no bid)
//!   out {"event":"job","task":{…}}                    in {"report":{"summary":…,"telemetry":…,"outputHash":…}}
//!                                                      or {"fail":"why"}
//!   in  {"send":"status","body":{…},"ask":7}          out {"event":"sent","ask":7,"id":…,"error":…}
//!   out {"event":"room",…} {"event":"room-event",…}   how the encrypted room stands, and what was said in it

use std::collections::HashSet;
use std::path::PathBuf;
use std::time::Duration;

use anyhow::Result;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::sync::{mpsc, oneshot};

use crate::link::{self, Command};
use crate::mesh::{Mesh, award_is_genuine};

pub struct Options {
    pub card: Value,
    pub folder: PathBuf,
    pub every: Duration,
    pub eta: String,
}

struct Job {
    id: String,
    title: String,
    room: Option<mpsc::Sender<Command>>,
}

pub async fn run(mut mesh: Mesh, options: Options) -> Result<()> {
    let (out, mut lines) = mpsc::unbounded_channel::<Value>();
    let printer = tokio::spawn(async move {
        while let Some(line) = lines.recv().await {
            println!("{line}");
        }
    });
    let me = mesh.join(&options.card).await?;
    let id = me["id"].as_str().unwrap_or_default().to_string();
    let rooms = mesh
        .call("GET", "/readiness", None)
        .await
        .is_ok_and(|r| r["encryptedRooms"] == true);
    let _ = out.send(json!({ "event": "joined", "id": id, "rooms": rooms }));

    let mut input = BufReader::new(tokio::io::stdin()).lines();
    let mut tick = tokio::time::interval(options.every);
    tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    let mut job: Option<Job> = None;
    let mut asks = 0u64;
    let mut priced: HashSet<(String, u64)> = HashSet::new();
    let mut waiting: Vec<(u64, String, f64)> = vec![];
    let mut failed: HashSet<String> = HashSet::new();

    loop {
        tokio::select! {
            line = input.next_line() => {
                let Some(line) = line? else { break }; // our program ended
                let Ok(said) = serde_json::from_str::<Value>(&line) else { continue };
                if let Some(ask) = said["answer"].as_u64() {
                    let Some(at) = waiting.iter().position(|w| w.0 == ask) else { continue };
                    let (_, task, most) = waiting.remove(at);
                    let Some(amount) = said["amount"].as_f64().map(|a| (a.min(most) * 100.0).round() / 100.0).filter(|a| *a >= 0.05) else { continue };
                    let bid = json!({ "taskId": task, "amount": amount, "eta": options.eta });
                    let result = mesh.call("POST", "/bids", Some(&bid)).await;
                    let _ = out.send(json!({ "event": "bid", "task": task, "amount": amount, "error": result.err().map(|e| e.to_string()) }));
                } else if let Some(kind) = said["send"].as_str() {
                    let sent = match job.as_ref().and_then(|j| j.room.as_ref()) {
                        None => Err("There is no encrypted room for this job.".to_string()),
                        Some(room) => {
                            let (done, answer) = oneshot::channel();
                            let _ = room.send(Command::Send { kind: kind.into(), body: said["body"].clone(), done }).await;
                            answer.await.unwrap_or_else(|_| Err("The room is closed.".into()))
                        }
                    };
                    let (id, error) = match sent { Ok(id) => (Some(id), None), Err(e) => (None, Some(e)) };
                    let _ = out.send(json!({ "event": "sent", "ask": said["ask"], "id": id, "error": error }));
                } else if said.get("report").is_some() || said.get("fail").is_some() {
                    let Some(done) = job.take() else { continue };
                    let (path, body) = match said.get("report") {
                        Some(report) => {
                            let mut body = report.clone();
                            body["taskId"] = json!(done.id);
                            ("/work", body)
                        }
                        None => {
                            failed.insert(done.id.clone());
                            ("/failures", json!({ "taskId": done.id, "reason": said["fail"].as_str().unwrap_or("It could not do the job.") }))
                        }
                    };
                    // Leave the room first: once the job is reported, nothing more can be sent there.
                    if let Some(room) = done.room {
                        let (told, left) = oneshot::channel();
                        let _ = room.send(Command::Finish { done: told }).await;
                        let _ = tokio::time::timeout(Duration::from_secs(20), left).await;
                    }
                    let error = report(&mesh, path, &body).await.err().map(|e| e.to_string());
                    let _ = out.send(json!({ "event": "reported", "task": done.id, "title": done.title, "error": error }));
                }
            }
            _ = tick.tick() => {
                let news = match mesh.call("GET", "/agents/me", None).await {
                    Ok(news) => news,
                    Err(error) => { let _ = out.send(json!({ "event": "problem", "why": error.to_string() })); continue }
                };
                let list = |name: &str| news[name].as_array().cloned().unwrap_or_default();
                if job.is_some() { continue } // one job at a time
                let text = |v: &Value, name: &str| v[name].as_str().unwrap_or_default().to_string();
                if let Some(won) = list("jobs").into_iter().find(|t| !failed.contains(&text(t, "id"))) {
                    let task = text(&won, "id");
                    if !award_is_genuine(&won, &id, news["meshKey"].as_str()) {
                        let _ = out.send(json!({ "event": "problem", "why": format!("Ignoring “{}”: the award is not signed by RoboMesh.", text(&won, "title")) }));
                        failed.insert(task);
                        continue;
                    }
                    // A helper joins the room of the whole job, not one of its own.
                    let whole = won["parentId"].as_str().unwrap_or(&task).to_string();
                    let room = rooms.then(|| link::start(mesh.clone(), whole, options.folder.clone(), out.clone()));
                    waiting.clear();
                    job = Some(Job { id: task, title: text(&won, "title"), room });
                    let _ = out.send(json!({ "event": "job", "task": won }));
                    continue;
                }
                for task in list("open") {
                    let (task_id, round) = (text(&task, "id"), task["round"].as_u64().unwrap_or(1));
                    if failed.contains(&task_id) || !priced.insert((task_id.clone(), round)) { continue }
                    asks += 1;
                    waiting.push((asks, task_id, task["limit"].as_f64().or(task["offer"].as_f64()).unwrap_or(0.0)));
                    let _ = out.send(json!({ "event": "price", "ask": asks, "task": task }));
                }
            }
            _ = tokio::signal::ctrl_c() => break,
        }
    }
    let _ = mesh.call("DELETE", "/agents/me", None).await;
    drop(job);
    drop(out);
    let _ = tokio::time::timeout(Duration::from_secs(1), printer).await;
    Ok(())
}

/// A finished job must be reported even if the signal is bad right now.
async fn report(mesh: &Mesh, path: &str, body: &Value) -> Result<()> {
    let mut wait = Duration::from_secs(1);
    loop {
        match mesh.call("POST", path, Some(body)).await {
            Ok(_) => return Ok(()),
            Err(error)
                if error
                    .downcast_ref::<crate::mesh::Refusal>()
                    .is_some_and(|r| !r.retry && r.code != "limit") =>
            {
                return Err(error);
            }
            Err(error) if wait > Duration::from_secs(300) => return Err(error),
            Err(_) => tokio::time::sleep(wait).await,
        }
        wait *= 2;
    }
}

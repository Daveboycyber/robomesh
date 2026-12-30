//! robomesh-robot: a small program that runs on the robot.

mod agent;
mod link;
mod mesh;

use std::path::PathBuf;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use robomesh_room::{DisputeKey, open_bundle};

const HELP: &str = "robomesh-robot

  robomesh-robot run            Join RoboMesh and work, driven over standard input and output (see agent.rs)
      ROBOMESH_URL              default https://robomesh.vercel.app
      ROBOT_CARD                {\"name\":…,\"maker\":…,\"role\":…,\"capabilities\":[…],\"kind\":…}
      ROBOT_FOLDER              where its key and open rooms are kept, private to it (default .robomesh)
      ROBOT_ETA, POLL_MS
  robomesh-robot dispute-key FILE
                                Make the dispute reviewer's key. FILE stays offline; the public half is printed
  robomesh-robot open-bundle FILE BUNDLE
                                Open and check a dispute bundle";

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let env = |name: &str, or: &str| {
        std::env::var(name)
            .ok()
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| or.into())
    };
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        ["run"] => {
            let folder = PathBuf::from(env("ROBOT_FOLDER", ".robomesh"));
            let card = serde_json::from_str(&env("ROBOT_CARD", ""))
                .context("ROBOT_CARD must describe the robot, as JSON")?;
            let mesh = mesh::Mesh::new(
                &env("ROBOMESH_URL", "https://robomesh.vercel.app"),
                mesh::load_key(&folder.join("robot.agent.key"))?,
            )?;
            let every =
                Duration::from_millis(env("POLL_MS", "3000").parse().unwrap_or(3000).max(100));
            agent::run(
                mesh,
                agent::Options {
                    card,
                    folder,
                    every,
                    eta: env("ROBOT_ETA", "5 min"),
                },
            )
            .await
        }
        ["dispute-key", file] => {
            let file = PathBuf::from(file);
            if file.exists() {
                bail!(
                    "{} is already there. Losing it means old bundles can never be opened.",
                    file.display()
                );
            }
            let key = DisputeKey::generate()?;
            mesh::write_private(&file, serde_json::to_string(&key)?.as_bytes())?;
            println!("DISPUTE_PUBLIC_KEY={}", key.public_key);
            Ok(())
        }
        ["open-bundle", file, bundle] => {
            let key: DisputeKey = serde_json::from_str(&std::fs::read_to_string(file)?)
                .context("that is not a dispute key file")?;
            println!(
                "{}",
                serde_json::to_string_pretty(&open_bundle(
                    &key.private_key,
                    &std::fs::read_to_string(bundle)?
                )?)?
            );
            Ok(())
        }
        _ => {
            println!("{HELP}");
            Ok(())
        }
    }
}

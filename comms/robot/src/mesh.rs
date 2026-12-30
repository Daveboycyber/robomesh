//! The RoboMesh API for a robot: every call is signed with its Ed25519 key.

use std::fs;
use std::io::Write;
use std::path::Path;
use std::time::Duration;

use anyhow::{Context, Result, bail};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ed25519_dalek::pkcs8::{DecodePrivateKey, EncodePrivateKey, spki::der::pem::LineEnding};
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};

pub fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as i64)
}

/// Write so that a power cut leaves the old file or the new one, and only we can read it.
pub fn write_private(path: &Path, data: &[u8]) -> Result<()> {
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder)?;
    }
    let mut beside = path.as_os_str().to_owned();
    beside.push(".new");
    let mut options = fs::OpenOptions::new();
    options.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut file = options.open(&beside)?;
    file.write_all(data)?;
    file.sync_all()?;
    fs::rename(&beside, path)?;
    Ok(())
}

/// The same key file as the Node.js connectors use. Losing it means a new id and a new record.
pub fn load_key(path: &Path) -> Result<SigningKey> {
    if !path.exists() {
        let mut seed = [0; 32];
        getrandom::fill(&mut seed).map_err(|e| anyhow::anyhow!("no randomness: {e}"))?;
        write_private(
            path,
            SigningKey::from_bytes(&seed)
                .to_pkcs8_pem(LineEnding::LF)?
                .as_bytes(),
        )?;
    }
    let pem =
        fs::read_to_string(path).with_context(|| format!("could not read {}", path.display()))?;
    SigningKey::from_pkcs8_pem(&pem)
        .with_context(|| format!("{} is not an Ed25519 key", path.display()))
}

/// RoboMesh said no. `retry`: the same call may work in a moment.
#[derive(Debug)]
pub struct Refusal {
    pub message: String,
    pub code: String,
    pub retry: bool,
}
impl std::fmt::Display for Refusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}
impl std::error::Error for Refusal {}

#[derive(Clone)]
pub struct Mesh {
    site: String,
    pub key: SigningKey,
    token: Option<String>,
    http: reqwest::Client,
}

impl Mesh {
    pub fn new(site: &str, key: SigningKey) -> Result<Mesh> {
        let http = reqwest::Client::builder()
            .timeout(Duration::from_secs(15))
            .build()?;
        Ok(Mesh {
            site: site.trim_end_matches('/').into(),
            key,
            token: None,
            http,
        })
    }
    pub fn public_key(&self) -> String {
        URL_SAFE_NO_PAD.encode(self.key.verifying_key().as_bytes())
    }

    pub async fn call(&self, method: &str, path: &str, body: Option<&Value>) -> Result<Value> {
        let text = body.map(Value::to_string).unwrap_or_default();
        let t = now();
        let hash: String = Sha256::digest(&text)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect();
        let sig = self
            .key
            .sign(format!("robomesh/1\n{method}\n/api{path}\n{t}\n{hash}").as_bytes());
        let mut request = self
            .http
            .request(method.parse()?, format!("{}/api{path}", self.site))
            .header("Content-Type", "application/json")
            .header(
                "RoboMesh-Signature",
                format!("t={t}, sig={}", URL_SAFE_NO_PAD.encode(sig.to_bytes())),
            );
        if let Some(token) = &self.token {
            request = request.bearer_auth(token);
        }
        if body.is_some() {
            request = request.body(text);
        }
        let Ok(response) = request.send().await else {
            bail!("RoboMesh did not answer at {}", self.site)
        };
        let data: Value = response
            .json()
            .await
            .context("RoboMesh sent something unreadable")?;
        if data["ok"] == true {
            return Ok(data);
        }
        Err(Refusal {
            message: data["error"].as_str().unwrap_or("RoboMesh refused.").into(),
            code: data["code"].as_str().unwrap_or("invalid").into(),
            retry: data["retry"] == true,
        }
        .into())
    }

    /// Join the mesh with a card: name, maker, role, capabilities and, if known, kind.
    pub async fn join(&mut self, card: &Value) -> Result<Value> {
        let mut card = card.clone();
        card["publicKey"] = json!(self.public_key());
        let joined = self.call("POST", "/agents", Some(&card)).await?;
        self.token = joined["agentToken"].as_str().map(Into::into);
        Ok(joined["agent"].clone())
    }
}

/// An award signed by RoboMesh really came from it. With no mesh key there is nothing to check.
pub fn award_is_genuine(task: &Value, me: &str, mesh_key: Option<&str>) -> bool {
    let Some(mesh_key) = mesh_key else {
        return true;
    };
    let check = || -> Option<()> {
        let award = &task["award"];
        let text = format!(
            "robomesh/1 award\n{}\n{me}\n{:.2}\n{}",
            task["id"].as_str()?,
            award["amount"].as_f64()?,
            award["at"].as_i64()?
        );
        let key: [u8; 32] = URL_SAFE_NO_PAD.decode(mesh_key).ok()?.try_into().ok()?;
        let sig: [u8; 64] = URL_SAFE_NO_PAD
            .decode(award["sig"].as_str()?)
            .ok()?
            .try_into()
            .ok()?;
        VerifyingKey::from_bytes(&key)
            .ok()?
            .verify_strict(text.as_bytes(), &Signature::from_bytes(&sig))
            .ok()
    };
    check().is_some()
}

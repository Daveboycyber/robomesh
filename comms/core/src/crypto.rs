use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ed25519_dalek::{Signature, Signer, SigningKey, VerifyingKey};
use hmac::{Hmac, KeyInit, Mac};
use sha2::{Digest, Sha256};

use crate::{Result, refused};

pub fn b64(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}
pub fn unb64(text: &str) -> Result<Vec<u8>> {
    URL_SAFE_NO_PAD
        .decode(text)
        .or_else(|_| refused("That is not valid base64url."))
}
pub fn sha256_hex(data: impl AsRef<[u8]>) -> String {
    hex(&Sha256::digest(data))
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Lines joined with a newline, as RoboMesh signs everything. A field that could hold a newline
/// would make two different messages look the same, so those are refused.
pub fn lines(parts: &[&str]) -> Result<String> {
    if parts.iter().any(|p| p.contains('\n')) {
        return refused("A signed field cannot contain a line break.");
    }
    Ok(parts.join("\n"))
}

pub fn sign(seed: &[u8; 32], text: &str) -> String {
    b64(&SigningKey::from_bytes(seed)
        .sign(text.as_bytes())
        .to_bytes())
}

/// The Ed25519 public key for a 32-byte seed, in base64url.
pub fn public_key(seed: &[u8; 32]) -> String {
    b64(SigningKey::from_bytes(seed).verifying_key().as_bytes())
}

pub fn verify(public: &str, text: &str, sig: &str) -> bool {
    let check = || -> Option<()> {
        let key: [u8; 32] = unb64(public).ok()?.try_into().ok()?;
        let sig: [u8; 64] = unb64(sig).ok()?.try_into().ok()?;
        let key = VerifyingKey::from_bytes(&key).ok()?;
        key.verify_strict(text.as_bytes(), &Signature::from_bytes(&sig))
            .ok()
    };
    check().is_some()
}

pub fn hmac(key: &[u8], text: &str) -> String {
    b64(&keyed(key, text).finalize().into_bytes())
}
/// Compared in constant time.
pub fn hmac_ok(key: &[u8], text: &str, given: &str) -> bool {
    unb64(given).is_ok_and(|given| keyed(key, text).verify_slice(&given).is_ok())
}
fn keyed(key: &[u8], text: &str) -> Hmac<Sha256> {
    let mut mac = Hmac::<Sha256>::new_from_slice(key).expect("HMAC takes a key of any length");
    mac.update(text.as_bytes());
    mac
}

/// The ids the mesh gives a robot with this key: today's, and the short one early robots keep.
pub fn agent_ids(public: &str) -> [String; 2] {
    let hash = sha256_hex(format!("robomesh-agent:{public}"));
    [format!("ag_{}", &hash[..32]), format!("ag_{}", &hash[..12])]
}

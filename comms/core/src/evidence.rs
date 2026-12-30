//! What may leave a room: signed receipts that say nothing about the content, and, only when
//! someone chooses to, a sealed bundle of messages that only the dispute reviewer can open.

use openmls_rust_crypto::OpenMlsRustCrypto;
use openmls_traits::OpenMlsProvider;
use openmls_traits::crypto::OpenMlsCrypto;
use openmls_traits::random::OpenMlsRand;
use openmls_traits::types::{Ciphersuite, HpkeCiphertext};
use serde::{Deserialize, Serialize};

use crate::crypto::{b64, lines, sha256_hex, sign, unb64, verify};
use crate::message::Message;
use crate::{Error, Result, mls, refused};

pub(crate) const SUITE: Ciphersuite =
    Ciphersuite::MLS_128_DHKEMX25519_CHACHA20POLY1305_SHA256_Ed25519;
const SEAL: &[u8] = b"robomesh/1 dispute bundle";

/// A running fingerprint of every message, in the relay's order. Two members who saw the same
/// messages have the same one.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Chain {
    pub count: u64,
    pub head: String,
}
impl Chain {
    pub fn add(&mut self, fingerprint: &str) {
        self.count += 1;
        self.head = sha256_hex(format!("{}\n{fingerprint}", self.head));
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Receipt {
    pub room: String,
    pub key: String,
    pub count: u64,
    pub head: String,
    pub at: i64,
    pub sig: String,
}
impl Receipt {
    fn text(&self) -> Result<String> {
        lines(&[
            "robomesh/1 receipt",
            &self.room,
            &self.key,
            &self.count.to_string(),
            &self.head,
            &self.at.to_string(),
        ])
    }
    pub(crate) fn new(
        room: &str,
        seed: &[u8; 32],
        key: &str,
        chain: &Chain,
        at: i64,
    ) -> Result<Receipt> {
        let mut r = Receipt {
            room: room.into(),
            key: key.into(),
            count: chain.count,
            head: chain.head.clone(),
            at,
            sig: String::new(),
        };
        r.sig = sign(seed, &r.text()?);
        Ok(r)
    }
}
pub fn verify_receipt(receipt: &Receipt) -> bool {
    receipt
        .text()
        .is_ok_and(|text| verify(&receipt.key, &text, &receipt.sig))
}

/// One line of a room's history. A message left out of a bundle still leaves its fingerprint, so a
/// reviewer can see that something was held back, and the chain still adds up.
#[derive(Clone, Debug, Serialize, Deserialize)]
pub(crate) struct Entry {
    pub fingerprint: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<Message>,
}

#[derive(Serialize, Deserialize)]
struct Bundle {
    room: String,
    receipt: Receipt,
    entries: Vec<Entry>,
}
#[derive(Serialize, Deserialize)]
struct Sealed {
    v: u8,
    room: String,
    kem: String,
    data: String,
}

/// The reviewer's key pair. The private half belongs offline, never on the RoboMesh server.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DisputeKey {
    pub private_key: String,
    pub public_key: String,
}
impl DisputeKey {
    pub fn generate() -> Result<DisputeKey> {
        let provider = OpenMlsRustCrypto::default();
        let seed: [u8; 32] = provider.rand().random_array().map_err(mls)?;
        let pair = provider
            .crypto()
            .derive_hpke_keypair(SUITE.hpke_config(), &seed)
            .map_err(mls)?;
        Ok(DisputeKey {
            private_key: b64(&pair.private),
            public_key: b64(&pair.public),
        })
    }
}

pub(crate) fn seal(receipt: Receipt, entries: Vec<Entry>, reviewer: &str) -> Result<String> {
    let room = receipt.room.clone();
    let plain = serde_json::to_vec(&Bundle {
        room: room.clone(),
        receipt,
        entries,
    })
    .map_err(|_| Error::State)?;
    let sealed = OpenMlsRustCrypto::default()
        .crypto()
        .hpke_seal(
            SUITE.hpke_config(),
            &unb64(reviewer)?,
            SEAL,
            room.as_bytes(),
            &plain,
        )
        .map_err(mls)?;
    let sealed = Sealed {
        v: 1,
        room,
        kem: b64(sealed.kem_output.as_slice()),
        data: b64(sealed.ciphertext.as_slice()),
    };
    serde_json::to_string(&sealed).map_err(|_| Error::State)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedBundle {
    pub room: String,
    pub receipt: Receipt,
    pub messages: Vec<Message>,
    /// How many messages the sender chose not to show
    pub withheld: usize,
}

/// Open a bundle and check all of it: every author's signature, and that nothing was added, removed
/// or put in another order since the receipt was signed.
pub fn open_bundle(private_key: &str, sealed: &str) -> Result<OpenedBundle> {
    let Ok(sealed) = serde_json::from_str::<Sealed>(sealed) else {
        return refused("That is not a RoboMesh dispute bundle.");
    };
    let input = HpkeCiphertext {
        kem_output: unb64(&sealed.kem)?.into(),
        ciphertext: unb64(&sealed.data)?.into(),
    };
    let plain = OpenMlsRustCrypto::default()
        .crypto()
        .hpke_open(
            SUITE.hpke_config(),
            &input,
            &unb64(private_key)?,
            SEAL,
            sealed.room.as_bytes(),
        )
        .or_else(|_| refused("This key does not open that bundle, or the bundle was changed."))?;
    let bundle: Bundle = serde_json::from_slice(&plain).map_err(|_| Error::State)?;
    if bundle.room != sealed.room
        || bundle.receipt.room != bundle.room
        || !verify_receipt(&bundle.receipt)
    {
        return refused("The receipt in this bundle is not genuine.");
    }
    let mut chain = Chain::default();
    let mut messages = vec![];
    for entry in &bundle.entries {
        if let Some(message) = &entry.message {
            if !message.verify(&bundle.room)
                || message.fingerprint(&bundle.room)? != entry.fingerprint
            {
                return refused(format!(
                    "Message {} was changed after it was signed.",
                    message.id
                ));
            }
            messages.push(message.clone());
        }
        chain.add(&entry.fingerprint);
    }
    if chain.head != bundle.receipt.head || chain.count != bundle.receipt.count {
        return refused("Messages were added, removed or reordered after the receipt was signed.");
    }
    let withheld = bundle.entries.len() - messages.len();
    Ok(OpenedBundle {
        room: bundle.room,
        receipt: bundle.receipt,
        messages,
        withheld,
    })
}

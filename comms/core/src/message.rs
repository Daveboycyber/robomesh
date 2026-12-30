use serde::{Deserialize, Serialize};

use crate::crypto::{lines, sha256_hex, sign, verify};
use crate::{Result, refused};

/// What a message is about. There is deliberately no stop, drive or motion kind: those stay on the
/// robot, with its own safety controller, and must never wait for a network.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    /// From the operator: what the job needs. Robots treat it as a request, not a command.
    Instruction,
    Status,
    Note,
    // Private: held back until everyone in the room is paired.
    Location,
    Map,
    Camera,
    Cargo,
}

impl Kind {
    pub fn is_private(self) -> bool {
        matches!(
            self,
            Kind::Location | Kind::Map | Kind::Camera | Kind::Cargo
        )
    }
    pub fn as_str(self) -> &'static str {
        match self {
            Kind::Instruction => "instruction",
            Kind::Status => "status",
            Kind::Note => "note",
            Kind::Location => "location",
            Kind::Map => "map",
            Kind::Camera => "camera",
            Kind::Cargo => "cargo",
        }
    }
    pub fn parse(text: &str) -> Result<Kind> {
        serde_json::from_value(text.into())
            .or_else(|_| refused(format!("“{text}” is not a kind of room message.")))
    }
}

/// One message, signed by its author, so it can be shown to a reviewer later if they choose to.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Message {
    pub id: String,
    pub kind: Kind,
    /// JSON, kept as the exact text that was signed
    pub body: String,
    pub at: i64,
    /// The author's identity key
    pub from: String,
    pub sig: String,
}

impl Message {
    pub(crate) fn new(
        room: &str,
        seed: &[u8; 32],
        from: &str,
        id: String,
        kind: Kind,
        body: String,
        at: i64,
    ) -> Result<Message> {
        let mut message = Message {
            id,
            kind,
            body,
            at,
            from: from.into(),
            sig: String::new(),
        };
        message.sig = sign(seed, &message.text(room)?);
        Ok(message)
    }
    fn text(&self, room: &str) -> Result<String> {
        lines(&[
            "robomesh/1 message",
            room,
            &self.from,
            &self.id,
            self.kind.as_str(),
            &self.at.to_string(),
            &sha256_hex(&self.body),
        ])
    }
    pub fn verify(&self, room: &str) -> bool {
        self.text(room)
            .is_ok_and(|text| verify(&self.from, &text, &self.sig))
    }
    /// Says nothing about the content, but nobody can swap the content without changing it. Covers
    /// the signature, so a short, guessable body cannot be found by trying likely ones.
    pub(crate) fn fingerprint(&self, room: &str) -> Result<String> {
        Ok(sha256_hex(format!("{}\n{}", self.text(room)?, self.sig)))
    }
}

/// Everything that travels inside the encryption.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(tag = "t", rename_all = "lowercase")]
pub(crate) enum Payload {
    Msg(Message),
    /// A robot does not know this operator's key yet and is showing a code for it.
    Ask,
    /// Operator to one robot: proof of having its code.
    Pair {
        to: String,
        mac: String,
    },
    /// The robot's proof back.
    Paired {
        mac: String,
    },
    /// The robot could not match the proof to the code it shows.
    WrongCode,
    /// Operator to all: the keys it has paired, so robots can trust each other through it.
    Vouch {
        keys: Vec<String>,
    },
}

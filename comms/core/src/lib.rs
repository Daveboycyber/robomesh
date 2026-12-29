//! RoboMesh encrypted job rooms.
//!
//! One room per awarded job: the operator, the hired robot and any helper the operator lets in.
//! Messages are encrypted end to end with MLS (RFC 9420). This crate has no network, clock or file
//! access: callers pass the time in, carry [`Outgoing`] messages to the relay, feed back what the
//! relay's ordered stream holds, and keep the bytes from [`Room::save`].
//!
//! The rules every client shares live here, so no app or robot can get them wrong on its own:
//! who may join, who may change the members, what needs pairing first, and when a room is over.

mod badge;
mod crypto;
mod evidence;
mod message;
mod pairing;
mod room;

pub use badge::{Badge, Role};
pub use crypto::{agent_ids, public_key};
pub use evidence::{DisputeKey, OpenedBundle, Receipt, open_bundle, verify_receipt};
pub use message::{Kind, Message};
pub use room::{Config, Event, MemberView, Outgoing, Room, View};

/// Why a call was refused. The text is safe to show to people.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Refused(String),
    #[error("This room is closed: {0}")]
    Closed(String),
    /// Private data was held back because someone in the room has not been paired.
    #[error("{0}")]
    NotPaired(String),
    #[error("The encryption library reported a problem: {0}")]
    Mls(String),
    #[error("The saved room could not be read.")]
    State,
}

pub type Result<T> = std::result::Result<T, Error>;

pub(crate) fn refused<T>(why: impl Into<String>) -> Result<T> {
    Err(Error::Refused(why.into()))
}
pub(crate) fn mls(error: impl std::fmt::Display) -> Error {
    Error::Mls(error.to_string())
}

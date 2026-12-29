//! Pairing: proof, without trusting RoboMesh, that the key at the other end is the right one.
//!
//! The robot shows a one-time code (100 random bits). Its owner gives it to the operator by any
//! route that is not RoboMesh. Each side then proves it has the code, over both identity keys. A
//! server that put its own key in between has the wrong keys in that proof and cannot make another.

use crate::crypto::{hmac, hmac_ok, lines};
use crate::{Result, refused};

/// No 0 or O, and no 1 or I. 32 letters, so 5 bits each.
const LETTERS: &[u8; 32] = b"23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const LENGTH: usize = 20;
/// Wrong codes a robot accepts before it makes a new one.
pub const MAX_TRIES: u8 = 5;

pub fn new_code(random: [u8; LENGTH]) -> String {
    let letters: Vec<char> = random
        .iter()
        .map(|b| LETTERS[(b % 32) as usize] as char)
        .collect();
    letters
        .chunks(5)
        .map(|c| c.iter().collect::<String>())
        .collect::<Vec<_>>()
        .join("-")
}

/// Accepts what people type: any case, with or without dashes and spaces.
pub fn clean(code: &str) -> Result<String> {
    let clean: String = code
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .collect::<String>()
        .to_ascii_uppercase();
    if clean.len() != LENGTH || !clean.bytes().all(|b| LETTERS.contains(&b)) {
        return refused(
            "That is not a pairing code. It has 20 letters and numbers, in four groups.",
        );
    }
    Ok(clean)
}

#[derive(Clone, Copy)]
pub enum Side {
    Operator,
    Robot,
}

fn text(side: Side, room: &str, operator: &str, robot: &str) -> Result<String> {
    let side = match side {
        Side::Operator => "from operator",
        Side::Robot => "from robot",
    };
    lines(&["robomesh/1 pair", side, room, operator, robot])
}
pub fn prove(code: &str, side: Side, room: &str, operator: &str, robot: &str) -> Result<String> {
    Ok(hmac(
        clean(code)?.as_bytes(),
        &text(side, room, operator, robot)?,
    ))
}
pub fn check(code: &str, side: Side, room: &str, operator: &str, robot: &str, mac: &str) -> bool {
    match (clean(code), text(side, room, operator, robot)) {
        (Ok(code), Ok(text)) => hmac_ok(code.as_bytes(), &text, mac),
        _ => false,
    }
}

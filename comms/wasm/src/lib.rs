//! The room for JavaScript: the same code in the browser and in Node.js. Objects cross as JSON
//! text. Errors carry a `code`: "closed", "not-paired" or "refused".

use std::collections::BTreeSet;

use robomesh_room::{Config, Error, Kind, Room};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_name = Error)]
    type JsError;
    #[wasm_bindgen(constructor, js_class = "Error")]
    fn new(message: &str) -> JsError;
    #[wasm_bindgen(method, setter)]
    fn set_code(this: &JsError, code: &str);
}

type Js<T> = Result<T, JsValue>;

fn fail(error: Error) -> JsValue {
    let js = JsError::new(&error.to_string());
    js.set_code(match error {
        Error::Closed(_) => "closed",
        Error::NotPaired(_) => "not-paired",
        _ => "refused",
    });
    js.into()
}
fn bad(what: &str) -> JsValue {
    fail(Error::Refused(what.into()))
}
fn json(value: &impl Serialize) -> Js<String> {
    serde_json::to_string(value).map_err(|_| bad("Could not be written as JSON."))
}
fn seed(bytes: &[u8]) -> Js<[u8; 32]> {
    bytes
        .try_into()
        .map_err(|_| bad("An identity seed is 32 bytes."))
}

#[wasm_bindgen(js_name = publicKey)]
pub fn public_key(bytes: &[u8]) -> Js<String> {
    Ok(robomesh_room::public_key(&seed(bytes)?))
}

#[wasm_bindgen(js_name = Room)]
pub struct JsRoom(Room);

#[wasm_bindgen(js_class = Room)]
impl JsRoom {
    pub fn open(config: &str, identity: &[u8], now: f64) -> Js<JsRoom> {
        let config: Config =
            serde_json::from_str(config).map_err(|_| bad("The room details are not complete."))?;
        Room::open(config, seed(identity)?, now as i64)
            .map(JsRoom)
            .map_err(fail)
    }
    pub fn restore(saved: &[u8], identity: &[u8]) -> Js<JsRoom> {
        Room::restore(saved, seed(identity)?)
            .map(JsRoom)
            .map_err(fail)
    }
    pub fn save(&self) -> Js<Vec<u8>> {
        self.0.save().map_err(fail)
    }
    #[wasm_bindgen(js_name = keyPackage)]
    pub fn key_package(&self) -> Option<String> {
        self.0.key_package().map(Into::into)
    }
    pub fn rejoin(&mut self, badge: &str, now: f64) -> Js<()> {
        let badge = serde_json::from_str(badge).map_err(|_| bad("The badge could not be read."))?;
        self.0.rejoin(badge, now as i64).map_err(fail)
    }
    /// The badge of whoever this key package belongs to, once checked, as JSON.
    pub fn admit(&mut self, key_package: &str, now: f64) -> Js<String> {
        json(&self.0.admit(key_package, now as i64).map_err(fail)?)
    }
    pub fn remove(&mut self, id: &str, now: f64) -> Js<()> {
        self.0.remove(id, now as i64).map_err(fail)
    }
    pub fn send(&mut self, kind: &str, body: &str, now: f64) -> Js<String> {
        self.0
            .send(Kind::parse(kind).map_err(fail)?, body, now as i64)
            .map_err(fail)
    }
    pub fn pair(&mut self, member: &str, code: &str, now: f64) -> Js<()> {
        self.0.pair(member, code, now as i64).map_err(fail)
    }
    /// JSON of the next thing to publish, or undefined.
    pub fn next(&mut self, now: f64) -> Js<Option<String>> {
        self.0
            .next(now as i64)
            .map_err(fail)?
            .map(|out| json(&out))
            .transpose()
    }
    /// JSON list of what happened.
    pub fn receive(&mut self, seq: f64, subject: &str, data: &str, now: f64) -> Js<String> {
        json(
            &self
                .0
                .receive(seq as u64, subject, data, now as i64)
                .map_err(fail)?,
        )
    }
    #[wasm_bindgen(js_name = takeEvents)]
    pub fn take_events(&mut self) -> Js<String> {
        json(&self.0.take_events())
    }
    #[wasm_bindgen(js_name = relayAt)]
    pub fn relay_at(&mut self, latest: f64) {
        self.0.relay_at(latest as u64);
    }
    pub fn view(&self) -> Js<String> {
        json(&self.0.view())
    }
    pub fn receipt(&self, now: f64) -> Js<String> {
        json(&self.0.receipt(now as i64).map_err(fail)?)
    }
    /// `show`: a JSON list of message ids.
    pub fn bundle(&self, show: &str, reviewer: &str, now: f64) -> Js<String> {
        let show: BTreeSet<String> =
            serde_json::from_str(show).map_err(|_| bad("Choose the messages to share."))?;
        self.0.bundle(&show, reviewer, now as i64).map_err(fail)
    }
    pub fn close(&mut self, reason: &str, keep_messages: bool) {
        self.0.close(reason, keep_messages);
    }
}

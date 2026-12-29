use std::collections::{BTreeMap, BTreeSet, VecDeque};

use openmls::prelude::*;
use openmls_basic_credential::SignatureKeyPair;
use openmls_rust_crypto::OpenMlsRustCrypto;
use serde::{Deserialize, Serialize};
use tls_codec::{Deserialize as _, Serialize as _};

use crate::badge::{Badge, Role};
use crate::crypto::{b64, public_key, sha256_hex, unb64};
use crate::evidence::{self, Chain, Entry, Receipt, SUITE};
use crate::message::{Kind, Message, Payload};
use crate::pairing::{self, Side};
use crate::{Error, Result, mls, refused};

/// Biggest message body, so one always fits the relay's limit once encrypted.
const MAX_BODY: usize = 400_000;
const MAX_QUEUE: usize = 200;
const MAX_MEMBERS: usize = 16;
/// How much message text is kept for reading back. Older messages keep only their fingerprint.
const KEEP_BODIES: usize = 2_000_000;
/// Messages already on their way when keys change can still be read, for this many changes.
const PAST_EPOCHS: usize = 5;
/// Hides the exact length of short messages.
const PADDING: usize = 256;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Config {
    /// The key RoboMesh signs badges with, from GET /api/identity
    pub mesh_key: String,
    pub badge: Badge,
    /// Identity keys this device paired with before
    #[serde(default)]
    pub paired: BTreeSet<String>,
}

/// Something to publish, exactly as it is. It stays first in line until the relay's stream shows it,
/// so publishing it twice is safe and losing it is not possible.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Outgoing {
    pub subject: String,
    /// For the relay's own duplicate check (Nats-Msg-Id)
    pub msg_id: String,
    pub data: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(
    tag = "type",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub enum Event {
    Joined {
        epoch: u64,
    },
    /// Members changed, so the keys did too
    Members {
        epoch: u64,
    },
    Message {
        message: Message,
        from: MemberView,
    },
    /// One of our own messages is in the stream
    Sent {
        id: String,
    },
    Paired {
        member: MemberView,
    },
    PairingFailed {
        member: String,
        reason: String,
    },
    /// A queued message was dropped
    Dropped {
        id: String,
        reason: String,
    },
    /// The relay skipped messages
    Gap {
        missing: u64,
    },
    /// Something in the stream was not genuine, or not allowed
    Rejected {
        seq: u64,
        reason: String,
    },
    /// We missed a key change and cannot read on. Call `rejoin`.
    Lost,
    Removed,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberView {
    pub id: String,
    pub name: String,
    pub role: Role,
    pub key: String,
    pub me: bool,
    /// Its key was confirmed: by us, or by an operator we are paired with
    pub paired: bool,
    /// This robot is showing a pairing code and waiting for it
    pub asks_code: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    pub room: String,
    pub role: Role,
    pub joined: bool,
    pub closed: Option<String>,
    pub until: i64,
    pub epoch: u64,
    pub members: Vec<MemberView>,
    /// Why private data cannot be sent now. Null: it can.
    pub private_blocked: Option<String>,
    /// Robots: the code to give the operator
    pub pair_code: Option<String>,
    /// Keys to remember, so the next room with them starts paired
    pub paired: BTreeSet<String>,
    pub queued: usize,
    pub messages: Vec<Message>,
    pub last_seq: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
enum Draft {
    Message(Message),
    Payload(Payload),
    Admit(String),
    Remove(String),
}

#[derive(Clone, Serialize, Deserialize)]
struct Inflight {
    out: Outgoing,
    draft: Draft,
}

#[derive(Serialize, Deserialize)]
struct Envelope {
    v: u8,
    data: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    welcome: Option<String>,
}

#[derive(Serialize, Deserialize)]
struct State {
    config: Config,
    joined: bool,
    closed: Option<String>,
    last_seq: u64,
    queue: VecDeque<Draft>,
    inflight: Option<Inflight>,
    key_package: Option<String>,
    /// Operator: the key package each member came in with, so a new one means it lost its keys
    admitted: BTreeMap<String, String>,
    /// Robots: keys the operator says it paired
    vouched: BTreeSet<String>,
    asks: BTreeSet<String>,
    /// Robot: the code on show, and wrong tries at it
    code: Option<(String, u8)>,
    /// Operator: codes typed in, waiting for the robot's proof
    codes: BTreeMap<String, String>,
    chain: Chain,
    log: Vec<Entry>,
}

#[derive(Serialize, Deserialize)]
struct Saved {
    v: u8,
    state: State,
    mls: Vec<(String, String)>,
}

pub struct Room {
    seed: [u8; 32],
    me: String,
    s: State,
    provider: OpenMlsRustCrypto,
    group: Option<MlsGroup>,
    events: Vec<Event>,
}

impl Room {
    /// Start a room: the operator creates it, a robot prepares to be let in.
    pub fn open(config: Config, seed: [u8; 32], now: i64) -> Result<Room> {
        let me = public_key(&seed);
        config
            .badge
            .check(&config.mesh_key, &config.badge.room, &me)?;
        if now >= config.badge.until {
            return refused("This room has already ended.");
        }
        let operator = config.badge.role == Role::Operator;
        let state = State {
            config,
            joined: false,
            closed: None,
            last_seq: 0,
            queue: VecDeque::new(),
            inflight: None,
            key_package: None,
            admitted: BTreeMap::new(),
            vouched: BTreeSet::new(),
            asks: BTreeSet::new(),
            code: None,
            codes: BTreeMap::new(),
            chain: Chain::default(),
            log: vec![],
        };
        let mut room = Room {
            seed,
            me,
            s: state,
            provider: OpenMlsRustCrypto::default(),
            group: None,
            events: vec![],
        };
        if operator {
            let config = MlsGroupCreateConfig::builder()
                .ciphersuite(SUITE)
                .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
                .use_ratchet_tree_extension(true)
                .max_past_epochs(PAST_EPOCHS)
                .padding_size(PADDING)
                .build();
            let id = GroupId::from_slice(room.id().as_bytes());
            let group = MlsGroup::new_with_group_id(
                &room.provider,
                &room.signer(),
                &config,
                id,
                room.credential(),
            )
            .map_err(mls)?;
            room.group = Some(group);
            room.s.joined = true;
        } else {
            room.new_code()?;
            room.new_key_package()?;
        }
        Ok(room)
    }

    /// Everything needed to carry on later. It holds the room's keys: store it privately, and
    /// store it BEFORE publishing what `next` returned, so no key is ever used twice.
    pub fn save(&self) -> Result<Vec<u8>> {
        let values = self
            .provider
            .storage()
            .values
            .read()
            .map_err(|_| Error::State)?;
        let mls = values.iter().map(|(k, v)| (b64(k), b64(v))).collect();
        #[derive(Serialize)]
        struct Out<'a> {
            v: u8,
            state: &'a State,
            mls: Vec<(String, String)>,
        }
        serde_json::to_vec(&Out {
            v: 1,
            state: &self.s,
            mls,
        })
        .map_err(|_| Error::State)
    }

    pub fn restore(saved: &[u8], seed: [u8; 32]) -> Result<Room> {
        let saved: Saved = serde_json::from_slice(saved).map_err(|_| Error::State)?;
        let me = public_key(&seed);
        if saved.v != 1 || saved.state.config.badge.key != me {
            return Err(Error::State);
        }
        let provider = OpenMlsRustCrypto::default();
        {
            let mut values = provider
                .storage()
                .values
                .write()
                .map_err(|_| Error::State)?;
            for (k, v) in &saved.mls {
                values.insert(unb64(k)?, unb64(v)?);
            }
        }
        let mut room = Room {
            seed,
            me,
            s: saved.state,
            provider,
            group: None,
            events: vec![],
        };
        if room.s.joined && room.s.closed.is_none() {
            let id = GroupId::from_slice(room.id().as_bytes());
            room.group = MlsGroup::load(room.provider.storage(), &id).map_err(mls)?;
            if room.group.is_none() {
                return Err(Error::State);
            }
        }
        Ok(room)
    }

    #[allow(clippy::misnamed_getters)] // the room's id: the badge's own `id` is the member's
    pub fn id(&self) -> &str {
        &self.s.config.badge.room
    }

    /// Robots: what the operator needs to let us in. Not secret.
    pub fn key_package(&self) -> Option<&str> {
        self.s.key_package.as_deref()
    }

    /// Robots, after `Lost`, or when the badge ran out before the operator came back: throw the old
    /// keys away and ask to be let in with a new badge. Queued messages are kept.
    pub fn rejoin(&mut self, badge: Badge, now: i64) -> Result<()> {
        self.in_time(now)?;
        let ours = &self.s.config.badge;
        badge.check(&self.s.config.mesh_key, &ours.room, &self.me)?;
        if badge.role != ours.role {
            return refused("The new badge is for another role.");
        }
        self.s.config.badge = badge;
        if self.role() == Role::Operator {
            return refused("The operator holds the room and cannot rejoin it.");
        }
        self.forget_keys();
        self.s.joined = false;
        self.s.vouched.clear();
        // Written for keys that are gone. The message itself goes out again.
        if let Some(Inflight {
            draft: draft @ Draft::Message(_),
            ..
        }) = self.s.inflight.take()
        {
            self.s.queue.push_front(draft);
        }
        self.new_key_package()
    }

    /// Operator: let a robot in. The caller has decided to; this checks that it is who it says.
    pub fn admit(&mut self, key_package: &str, now: i64) -> Result<Badge> {
        self.operator_only(now)?;
        let (package, badge) = self.read_key_package(key_package)?;
        if badge.role == Role::Operator || badge.key == self.me {
            return refused("Only robots can be let in.");
        }
        if now >= badge.join_by {
            return refused("The robot's badge is out of date. It needs to ask again.");
        }
        let hash = sha256_hex(package.tls_serialize_detached().map_err(mls)?);
        if self.s.admitted.get(&badge.key) == Some(&hash) {
            return Ok(badge); // already in, or on its way
        }
        if self
            .members()
            .iter()
            .any(|m| m.id == badge.id && m.key != badge.key)
        {
            return refused("Someone else in the room has that id.");
        }
        if self.members().len() >= MAX_MEMBERS {
            return refused("This room is full.");
        }
        self.s.admitted.insert(badge.key.clone(), hash);
        self.s.queue.push_back(Draft::Admit(key_package.into()));
        Ok(badge)
    }

    /// Operator: take a robot out. The keys change, so it cannot read anything sent after this.
    pub fn remove(&mut self, id: &str, now: i64) -> Result<()> {
        self.operator_only(now)?;
        // Not only current members: it may still be waiting for its turn to be let in.
        let key = self
            .members()
            .into_iter()
            .find(|m| m.id == id && !m.me)
            .map(|m| m.key);
        let waiting = self
            .s
            .queue
            .iter()
            .chain(self.s.inflight.as_ref().map(|i| &i.draft))
            .find_map(|d| match d {
                Draft::Admit(package) => self
                    .read_key_package(package)
                    .ok()
                    .map(|(_, b)| b)
                    .filter(|b| b.id == id)
                    .map(|b| b.key),
                _ => None,
            });
        let Some(key) = key.or(waiting) else {
            return refused("That robot is not in the room.");
        };
        self.s.admitted.remove(&key);
        self.s.queue.push_back(Draft::Remove(key));
        Ok(())
    }

    /// Queue a message. It goes out when the relay can be reached. Returns its id.
    pub fn send(&mut self, kind: Kind, body: &str, now: i64) -> Result<String> {
        self.in_time(now)?;
        if kind == Kind::Instruction && self.role() != Role::Operator {
            return refused("Only the operator gives instructions.");
        }
        if body.len() > MAX_BODY {
            return refused(format!(
                "That is too big for a room message. The most is {} KB.",
                MAX_BODY / 1000
            ));
        }
        if serde_json::from_str::<serde_json::Value>(body).is_err() {
            return refused("A message body must be JSON.");
        }
        if self.s.queue.len() >= MAX_QUEUE {
            return refused("Too many messages are waiting to be sent.");
        }
        if kind.is_private()
            && let Some(why) = self.private_blocked()
        {
            return Err(Error::NotPaired(why));
        }
        let id = b64(&self.provider.rand().random_array::<12>().map_err(mls)?);
        let message = Message::new(
            self.id(),
            &self.seed,
            &self.me,
            id.clone(),
            kind,
            body.into(),
            now,
        )?;
        self.s.queue.push_back(Draft::Message(message));
        Ok(id)
    }

    /// Operator: use the code a robot is showing.
    pub fn pair(&mut self, member: &str, code: &str, now: i64) -> Result<()> {
        self.operator_only(now)?;
        let Some(robot) = self.members().into_iter().find(|m| m.id == member && !m.me) else {
            return refused("That robot is not in the room yet.");
        };
        let mac = pairing::prove(code, Side::Operator, self.id(), &self.me, &robot.key)?;
        self.s
            .codes
            .insert(robot.key.clone(), pairing::clean(code)?);
        self.s
            .queue
            .push_back(Draft::Payload(Payload::Pair { to: robot.key, mac }));
        Ok(())
    }

    /// The next thing to publish, if any. Keep calling `receive` with what the stream holds: this
    /// returns the same thing until it shows up there.
    pub fn next(&mut self, now: i64) -> Result<Option<Outgoing>> {
        self.in_time(now)?;
        while self.s.inflight.is_none() && self.s.joined {
            let Some(draft) = self.s.queue.pop_front() else {
                break;
            };
            match self.encrypt(&draft) {
                Ok(Some(out)) => self.s.inflight = Some(Inflight { out, draft }),
                Ok(None) => {}
                Err(error) => {
                    let id = match draft {
                        Draft::Message(m) => m.id,
                        Draft::Admit(_) => "admit".into(),
                        Draft::Remove(_) => "remove".into(),
                        Draft::Payload(_) => "pairing".into(),
                    };
                    self.events.push(Event::Dropped {
                        id,
                        reason: error.to_string(),
                    });
                }
            }
        }
        Ok(self.s.inflight.as_ref().map(|i| i.out.clone()))
    }

    /// Take one item from the relay's stream, in order. Nothing in it is trusted: what does not
    /// check out becomes a `Rejected` event, never an error that stops the room.
    pub fn receive(&mut self, seq: u64, subject: &str, data: &str, now: i64) -> Result<Vec<Event>> {
        self.in_time(now)?;
        if seq > self.s.last_seq {
            if seq > self.s.last_seq + 1
                && self.s.joined
                && (self.s.last_seq > 0 || self.role() == Role::Operator)
            {
                self.events.push(Event::Gap {
                    missing: seq - self.s.last_seq - 1,
                });
            }
            self.s.last_seq = seq;
            let done = if self
                .s
                .inflight
                .as_ref()
                .is_some_and(|i| i.out.data == data && i.out.subject == subject)
            {
                self.confirmed()
            } else if subject == self.control() {
                self.control_item(data)
            } else {
                self.message_item(data)
            };
            if let Err(error) = done {
                self.events.push(Event::Rejected {
                    seq,
                    reason: error.to_string(),
                });
            }
        }
        Ok(std::mem::take(&mut self.events))
    }

    /// Events from calls that do not return them.
    pub fn take_events(&mut self) -> Vec<Event> {
        std::mem::take(&mut self.events)
    }

    /// The relay's stream starts again from a lower number, as after losing its disk: read it from
    /// the start. Anything we have seen before is refused by the encryption, not shown twice.
    pub fn relay_at(&mut self, latest: u64) {
        if latest < self.s.last_seq {
            self.s.last_seq = 0;
        }
    }

    pub fn view(&self) -> View {
        View {
            room: self.id().into(),
            role: self.role(),
            joined: self.s.joined,
            closed: self.s.closed.clone(),
            until: self.s.config.badge.until,
            epoch: self.group.as_ref().map_or(0, |g| g.epoch().as_u64()),
            members: self.members(),
            private_blocked: self.private_blocked(),
            pair_code: self.s.code.as_ref().map(|(code, _)| code.clone()),
            paired: self.s.config.paired.clone(),
            queued: self.s.queue.len() + usize::from(self.s.inflight.is_some()),
            messages: self
                .s
                .log
                .iter()
                .filter_map(|e| e.message.clone())
                .collect(),
            last_seq: self.s.last_seq,
        }
    }

    /// Signed proof of what this member has seen, that gives away nothing about it.
    pub fn receipt(&self, now: i64) -> Result<Receipt> {
        Receipt::new(self.id(), &self.seed, &self.me, &self.s.chain, now)
    }

    /// Opt-in: messages for the dispute reviewer, readable by nobody else. Those not in `show` are
    /// left out, and the reviewer can see how many were.
    pub fn bundle(&self, show: &BTreeSet<String>, reviewer: &str, now: i64) -> Result<String> {
        let entries = self
            .s
            .log
            .iter()
            .map(|e| Entry {
                fingerprint: e.fingerprint.clone(),
                message: e.message.clone().filter(|m| show.contains(&m.id)),
            })
            .collect();
        evidence::seal(self.receipt(now)?, entries, reviewer)
    }

    /// The job is over: delete every key. `keep_messages` leaves the text already on this device,
    /// so its owner can still make a dispute bundle.
    pub fn close(&mut self, reason: &str, keep_messages: bool) {
        self.forget_keys();
        self.s.joined = false;
        self.s.closed.get_or_insert_with(|| reason.into());
        self.s.queue.clear();
        self.s.inflight = None;
        self.s.key_package = None;
        self.s.code = None;
        self.s.codes.clear();
        if !keep_messages {
            for entry in &mut self.s.log {
                entry.message = None;
            }
        }
    }

    // ── inside ──────────────────────────────────────────────────────────────────────────────────

    fn role(&self) -> Role {
        self.s.config.badge.role
    }
    fn control(&self) -> String {
        format!("room.{}.control", self.id())
    }
    fn signer(&self) -> SignatureKeyPair {
        let public = unb64(&self.me).expect("our own key");
        SignatureKeyPair::from_raw(SUITE.signature_algorithm(), self.seed.to_vec(), public)
    }
    fn credential(&self) -> CredentialWithKey {
        let badge = &self.s.config.badge;
        CredentialWithKey {
            credential: badge.credential(),
            signature_key: unb64(&badge.key).expect("our own key").into(),
        }
    }

    fn alive(&self) -> Result<()> {
        self.s
            .closed
            .clone()
            .map_or(Ok(()), |why| Err(Error::Closed(why)))
    }
    fn in_time(&mut self, now: i64) -> Result<()> {
        if self.s.closed.is_none() && now >= self.s.config.badge.until {
            self.close("its time ran out.", self.role() == Role::Operator);
        }
        self.alive()
    }
    fn operator_only(&mut self, now: i64) -> Result<()> {
        self.in_time(now)?;
        if self.role() == Role::Operator {
            Ok(())
        } else {
            refused("Only the operator can do that.")
        }
    }

    fn forget_keys(&mut self) {
        if let Some(mut group) = self.group.take() {
            let _ = group.delete(self.provider.storage());
        }
        self.provider = OpenMlsRustCrypto::default();
    }
    fn new_code(&mut self) -> Result<()> {
        self.s.code = Some((
            pairing::new_code(self.provider.rand().random_array().map_err(mls)?),
            0,
        ));
        Ok(())
    }
    fn new_key_package(&mut self) -> Result<()> {
        let bundle = KeyPackage::builder()
            .build(SUITE, &self.provider, &self.signer(), self.credential())
            .map_err(mls)?;
        self.s.key_package = Some(b64(&bundle
            .key_package()
            .tls_serialize_detached()
            .map_err(mls)?));
        Ok(())
    }
    fn read_key_package(&self, text: &str) -> Result<(KeyPackage, Badge)> {
        let package = KeyPackageIn::tls_deserialize_exact(unb64(text)?)
            .map_err(mls)?
            .validate(self.provider.crypto(), ProtocolVersion::Mls10)
            .map_err(mls)?;
        if package.ciphersuite() != SUITE {
            return refused("The robot uses another kind of encryption.");
        }
        let badge = self.check_leaf(
            package.leaf_node().credential(),
            package.leaf_node().signature_key().as_slice(),
        )?;
        Ok((package, badge))
    }
    fn check_leaf(&self, credential: &Credential, key: &[u8]) -> Result<Badge> {
        let badge = Badge::from_credential(credential)?;
        badge.check(&self.s.config.mesh_key, self.id(), &b64(key))?;
        Ok(badge)
    }

    /// Everyone in the room. All of them were checked when they came in.
    fn badges(&self) -> Vec<(LeafNodeIndex, Badge)> {
        let Some(group) = &self.group else {
            return vec![];
        };
        group
            .members()
            .filter_map(|m| Some((m.index, Badge::from_credential(&m.credential).ok()?)))
            .collect()
    }
    fn members(&self) -> Vec<MemberView> {
        self.badges()
            .into_iter()
            .map(|(_, badge)| self.member_view(badge))
            .collect()
    }
    fn member_view(&self, badge: Badge) -> MemberView {
        let me = badge.key == self.me;
        MemberView {
            paired: me || self.trusts(&badge),
            asks_code: self.s.asks.contains(&badge.key),
            me,
            id: badge.id,
            name: badge.name,
            role: badge.role,
            key: badge.key,
        }
    }
    /// We paired with it, or an operator we paired with says it did.
    fn trusts(&self, badge: &Badge) -> bool {
        let paired = &self.s.config.paired;
        if badge.role == Role::Operator || self.role() == Role::Operator {
            return paired.contains(&badge.key);
        }
        self.s.vouched.contains(&badge.key)
            && self
                .badges()
                .iter()
                .any(|(_, b)| b.role == Role::Operator && paired.contains(&b.key))
    }
    fn private_blocked(&self) -> Option<String> {
        if self.s.closed.is_some() {
            return Some("The room is closed.".into());
        }
        let others: Vec<_> = self.members().into_iter().filter(|m| !m.me).collect();
        if others.is_empty() {
            return Some("Nobody else is in the room yet.".into());
        }
        let names: Vec<_> = others
            .into_iter()
            .filter(|m| !m.paired)
            .map(|m| m.name)
            .collect();
        (!names.is_empty()).then(|| {
            format!(
                "Not paired yet: {}. Locations, maps, camera and cargo details wait for that.",
                names.join(", ")
            )
        })
    }

    fn encrypt(&mut self, draft: &Draft) -> Result<Option<Outgoing>> {
        let signer = self.signer();
        match draft {
            Draft::Message(message) => {
                // Checked again: someone unpaired may have come in while this waited.
                if message.kind.is_private()
                    && let Some(why) = self.private_blocked()
                {
                    return Err(Error::NotPaired(why));
                }
                self.seal(&Payload::Msg(message.clone())).map(Some)
            }
            Draft::Payload(payload) => self.seal(payload).map(Some),
            Draft::Admit(package) => {
                let (package, badge) = self.read_key_package(package)?;
                if !self.s.admitted.contains_key(&badge.key) {
                    return Ok(None); // taken out again before it got in
                }
                let old = self
                    .badges()
                    .into_iter()
                    .find(|(_, b)| b.key == badge.key)
                    .map(|(i, _)| i);
                let group = self.group.as_mut().ok_or(Error::State)?;
                let (commit, welcome) = match old {
                    Some(index) => {
                        let m = group
                            .swap_members(&self.provider, &signer, &[index], &[package])
                            .map_err(mls)?;
                        (m.commit, m.welcome)
                    }
                    None => {
                        let (commit, welcome, _) = group
                            .add_members(&self.provider, &signer, &[package])
                            .map_err(mls)?;
                        (commit, welcome)
                    }
                };
                self.outgoing(self.control(), &commit, Some(&welcome))
                    .map(Some)
            }
            Draft::Remove(key) => {
                let Some((index, _)) = self.badges().into_iter().find(|(_, b)| &b.key == key)
                else {
                    return Ok(None);
                };
                let group = self.group.as_mut().ok_or(Error::State)?;
                let (commit, _, _) = group
                    .remove_members(&self.provider, &signer, &[index])
                    .map_err(mls)?;
                self.outgoing(self.control(), &commit, None).map(Some)
            }
        }
    }
    fn seal(&mut self, payload: &Payload) -> Result<Outgoing> {
        let signer = self.signer();
        let plain = serde_json::to_vec(payload).map_err(|_| Error::State)?;
        let group = self.group.as_mut().ok_or(Error::State)?;
        let sealed = group
            .create_message(&self.provider, &signer, &plain)
            .map_err(mls)?;
        self.outgoing(
            format!("room.{}.msg.{}", self.id(), self.s.config.badge.id),
            &sealed,
            None,
        )
    }
    fn outgoing(
        &self,
        subject: String,
        message: &MlsMessageOut,
        welcome: Option<&MlsMessageOut>,
    ) -> Result<Outgoing> {
        let bytes = |m: &MlsMessageOut| m.tls_serialize_detached().map(|b| b64(&b)).map_err(mls);
        let envelope = Envelope {
            v: 1,
            data: bytes(message)?,
            welcome: welcome.map(bytes).transpose()?,
        };
        let data = serde_json::to_string(&envelope).map_err(|_| Error::State)?;
        Ok(Outgoing {
            subject,
            msg_id: sha256_hex(&data),
            data,
        })
    }

    /// Our own item is in the stream: only now does it count.
    fn confirmed(&mut self) -> Result<()> {
        let Some(Inflight { draft, .. }) = self.s.inflight.take() else {
            return Ok(());
        };
        match draft {
            Draft::Message(message) => {
                self.events.push(Event::Sent {
                    id: message.id.clone(),
                });
                self.record(message)
            }
            Draft::Payload(_) => Ok(()),
            Draft::Admit(_) | Draft::Remove(_) => {
                self.group
                    .as_mut()
                    .ok_or(Error::State)?
                    .merge_pending_commit(&self.provider)
                    .map_err(mls)?;
                self.members_changed();
                Ok(())
            }
        }
    }
    fn members_changed(&mut self) {
        let here: BTreeSet<_> = self.badges().into_iter().map(|(_, b)| b.key).collect();
        self.s.asks.retain(|k| here.contains(k));
        self.s.vouched.retain(|k| here.contains(k));
        self.s.codes.retain(|k, _| here.contains(k));
        self.events.push(Event::Members {
            epoch: self.view_epoch(),
        });
        self.vouch();
    }
    fn view_epoch(&self) -> u64 {
        self.group.as_ref().map_or(0, |g| g.epoch().as_u64())
    }
    /// Operator: tell the robots which keys we paired. Sent again whenever the members change.
    fn vouch(&mut self) {
        if self.role() != Role::Operator {
            return;
        }
        let keys: Vec<_> = self
            .members()
            .into_iter()
            .filter(|m| m.paired && !m.me)
            .map(|m| m.key)
            .collect();
        if !keys.is_empty() {
            self.s
                .queue
                .push_front(Draft::Payload(Payload::Vouch { keys }));
        }
    }
    fn record(&mut self, message: Message) -> Result<()> {
        let fingerprint = message.fingerprint(self.id())?;
        self.s.chain.add(&fingerprint);
        self.s.log.push(Entry {
            fingerprint,
            message: Some(message),
        });
        let mut kept = 0;
        for entry in self.s.log.iter_mut().rev() {
            kept += entry.message.as_ref().map_or(0, |m| m.body.len());
            if kept > KEEP_BODIES {
                entry.message = None;
            }
        }
        Ok(())
    }

    fn open_envelope(data: &str) -> Result<(ProtocolMessage, Option<String>)> {
        let Ok(envelope) = serde_json::from_str::<Envelope>(data) else {
            return refused("It is not a room message.");
        };
        if envelope.v != 1 {
            return refused("It is from a newer version of RoboMesh.");
        }
        let message = MlsMessageIn::tls_deserialize_exact(unb64(&envelope.data)?).map_err(mls)?;
        Ok((
            message.try_into_protocol_message().map_err(mls)?,
            envelope.welcome,
        ))
    }
    /// Is this from keys we have not reached? Then we missed a change.
    fn ahead(&mut self, message: &ProtocolMessage) -> bool {
        let ahead = message.epoch().as_u64() > self.view_epoch();
        if ahead {
            self.events.push(Event::Lost);
        }
        ahead
    }

    fn control_item(&mut self, data: &str) -> Result<()> {
        let (message, welcome) = Self::open_envelope(data)?;
        if !self.s.joined {
            return welcome.map_or(Ok(()), |w| self.try_welcome(&w));
        }
        if self.role() == Role::Operator {
            return refused("Only this device can change the members.");
        }
        if self.ahead(&message) {
            return Ok(());
        }
        let group = self.group.as_mut().ok_or(Error::State)?;
        let processed = group
            .process_message(&self.provider, message)
            .map_err(mls)?;
        let sender = processed.credential().clone();
        let from_member = matches!(processed.sender(), Sender::Member(_));
        let ProcessedMessageContent::StagedCommitMessage(commit) = processed.into_content() else {
            return refused("Only changes to the members belong here.");
        };
        let author = Badge::from_credential(&sender)?;
        if !from_member || author.role != Role::Operator {
            return refused("Only the operator can change the members.");
        }
        if commit
            .queued_proposals()
            .any(|p| !matches!(p.proposal(), Proposal::Add(_) | Proposal::Remove(_)))
        {
            return refused("Only adding and removing members is allowed.");
        }
        if let Some(leaf) = commit.update_path_leaf_node()
            && (leaf.credential() != &sender || b64(leaf.signature_key().as_slice()) != author.key)
        {
            return refused("The operator's identity cannot change.");
        }
        for add in commit.add_proposals() {
            let leaf = add.add_proposal().key_package().leaf_node();
            if self
                .check_leaf(leaf.credential(), leaf.signature_key().as_slice())?
                .role
                == Role::Operator
            {
                return refused("A room has one operator.");
            }
        }
        let removed = commit.self_removed();
        let group = self.group.as_mut().ok_or(Error::State)?;
        group
            .merge_staged_commit(&self.provider, *commit)
            .map_err(mls)?;
        if removed {
            self.close("the operator took this robot out of it.", false);
            self.events.push(Event::Removed);
        } else {
            self.members_changed();
        }
        Ok(())
    }

    fn try_welcome(&mut self, welcome: &str) -> Result<()> {
        let message = MlsMessageIn::tls_deserialize_exact(unb64(welcome)?).map_err(mls)?;
        let MlsMessageBodyIn::Welcome(welcome) = message.extract() else {
            return refused("It is not a welcome.");
        };
        let config = MlsGroupJoinConfig::builder()
            .wire_format_policy(PURE_CIPHERTEXT_WIRE_FORMAT_POLICY)
            .use_ratchet_tree_extension(true)
            .max_past_epochs(PAST_EPOCHS)
            .padding_size(PADDING)
            .build();
        let staged = match StagedWelcome::new_from_welcome(&self.provider, &config, welcome, None) {
            Ok(staged) => staged,
            Err(WelcomeError::NoMatchingKeyPackage) => return Ok(()), // for someone else, or an older try of ours
            Err(error) => {
                // Its one-time key may be used up, so ask again with a new one.
                self.events.push(Event::Lost);
                return Err(mls(error));
            }
        };
        let check = || -> Result<()> {
            if staged.group_context().group_id().as_slice() != self.id().as_bytes() {
                return refused("The welcome is for another room.");
            }
            let mut ids = BTreeSet::new();
            let mut operators = 0;
            for m in staged.members() {
                let badge = self.check_leaf(&m.credential, &m.signature_key)?;
                operators += usize::from(badge.role == Role::Operator);
                if !ids.insert(badge.id) {
                    return refused("Two members have the same id.");
                }
            }
            let sender =
                Badge::from_credential(staged.welcome_sender().map_err(mls)?.credential())?;
            if operators != 1 || sender.role != Role::Operator {
                return refused("The welcome is not from the operator.");
            }
            Ok(())
        };
        if let Err(error) = check() {
            self.events.push(Event::Lost);
            return Err(error);
        }
        self.group = Some(staged.into_group(&self.provider).map_err(mls)?);
        self.s.joined = true;
        self.s.key_package = None;
        self.events.push(Event::Joined {
            epoch: self.view_epoch(),
        });
        let paired = &self.s.config.paired;
        if !self
            .badges()
            .iter()
            .any(|(_, b)| b.role == Role::Operator && paired.contains(&b.key))
        {
            self.s.queue.push_front(Draft::Payload(Payload::Ask));
        }
        Ok(())
    }

    fn message_item(&mut self, data: &str) -> Result<()> {
        if !self.s.joined {
            return Ok(()); // from before our time
        }
        let (message, _) = Self::open_envelope(data)?;
        if self.ahead(&message) {
            return Ok(());
        }
        let group = self.group.as_mut().ok_or(Error::State)?;
        let processed = group
            .process_message(&self.provider, message)
            .map_err(mls)?;
        let from = Badge::from_credential(processed.credential())?;
        let plain = match processed.into_content() {
            ProcessedMessageContent::ApplicationMessage(m) => m.into_bytes(),
            ProcessedMessageContent::OwnPrivateMessage => return Ok(()),
            _ => return refused("Only the operator can change the members."),
        };
        // Keys from before a removal are kept a little while for late messages. Not for its.
        if !self.badges().iter().any(|(_, b)| b.key == from.key) {
            return refused(format!("{} is no longer in the room.", from.name));
        }
        let Ok(payload) = serde_json::from_slice::<Payload>(&plain) else {
            return refused("It could not be read.");
        };
        match payload {
            Payload::Msg(message) => {
                if message.from != from.key || !message.verify(self.id()) {
                    return refused("Its signature does not match who sent it.");
                }
                if message.kind == Kind::Instruction && from.role != Role::Operator {
                    return refused("Only the operator gives instructions.");
                }
                self.record(message.clone())?;
                let from = self.member_view(from);
                self.events.push(Event::Message { message, from });
                Ok(())
            }
            Payload::Ask if self.role() == Role::Operator => {
                self.s.asks.insert(from.key);
                Ok(())
            }
            Payload::WrongCode if self.role() == Role::Operator => {
                if self.s.codes.remove(&from.key).is_some() {
                    self.events.push(Event::PairingFailed {
                        member: from.id,
                        reason: "The robot did not accept that code. Check it and try again."
                            .into(),
                    });
                }
                Ok(())
            }
            Payload::Pair { to, mac } if from.role == Role::Operator && to == self.me => {
                self.pair_request(from, &mac)
            }
            Payload::Paired { mac } if self.role() == Role::Operator => self.pair_reply(from, &mac),
            Payload::Vouch { keys } if from.role == Role::Operator => {
                self.s.vouched = keys.into_iter().collect();
                Ok(())
            }
            _ => Ok(()), // for someone else
        }
    }

    fn pair_request(&mut self, operator: Badge, mac: &str) -> Result<()> {
        let Some((code, tries)) = self.s.code.clone() else {
            return Ok(());
        };
        if !pairing::check(
            &code,
            Side::Operator,
            self.id(),
            &operator.key,
            &self.me,
            mac,
        ) {
            let changed = tries + 1 >= pairing::MAX_TRIES;
            if changed {
                self.new_code()?
            } else {
                self.s.code = Some((code, tries + 1))
            }
            let reason = if changed {
                "Too many wrong codes, so there is a new one."
            } else {
                "The operator sent a wrong code."
            };
            self.events.push(Event::PairingFailed {
                member: operator.id,
                reason: reason.into(),
            });
            self.s.queue.push_back(Draft::Payload(Payload::WrongCode));
            return Ok(());
        }
        let mac = pairing::prove(&code, Side::Robot, self.id(), &operator.key, &self.me)?;
        self.s.config.paired.insert(operator.key.clone());
        self.new_code()?; // a code works once
        self.s
            .queue
            .push_front(Draft::Payload(Payload::Paired { mac }));
        self.events.push(Event::Paired {
            member: self.member_view(operator),
        });
        Ok(())
    }
    fn pair_reply(&mut self, robot: Badge, mac: &str) -> Result<()> {
        let Some(code) = self.s.codes.remove(&robot.key) else {
            return Ok(());
        };
        if !pairing::check(&code, Side::Robot, self.id(), &self.me, &robot.key, mac) {
            self.events.push(Event::PairingFailed {
                member: robot.id,
                reason: "The robot's answer does not match the code. Do not trust this robot."
                    .into(),
            });
            return Ok(());
        }
        self.s.config.paired.insert(robot.key.clone());
        self.s.asks.remove(&robot.key);
        self.events.push(Event::Paired {
            member: self.member_view(robot),
        });
        self.vouch();
        Ok(())
    }
}

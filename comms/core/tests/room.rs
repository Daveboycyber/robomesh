//! The room rules, tried against a relay that is honest, slow, lossy or hostile.

use std::collections::BTreeSet;

use base64::Engine;
use ed25519_dalek::{Signer, SigningKey};
use robomesh_room::*;

const NOW: i64 = 1_800_000_000_000;
const UNTIL: i64 = NOW + 3_600_000;
const MESH: [u8; 32] = [9; 32];
const OPERATOR: [u8; 32] = [1; 32];
const ROBOT: [u8; 32] = [2; 32];
const HELPER: [u8; 32] = [3; 32];

fn badge_by(mesh: &[u8; 32], seed: &[u8; 32], role: Role, name: &str) -> Badge {
    let key = public_key(seed);
    let id = if role == Role::Operator {
        "operator".into()
    } else {
        agent_ids(&key)[0].clone()
    };
    let mut badge = Badge {
        room: "rm_1".into(),
        role,
        id,
        name: name.into(),
        key,
        join_by: NOW + 600_000,
        until: UNTIL,
        sig: String::new(),
    };
    let sig = SigningKey::from_bytes(mesh).sign(badge.text().unwrap().as_bytes());
    badge.sig = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(sig.to_bytes());
    badge
}
fn config(seed: &[u8; 32], role: Role, name: &str) -> Config {
    Config {
        mesh_key: public_key(&MESH),
        badge: badge_by(&MESH, seed, role, name),
        paired: BTreeSet::new(),
    }
}
fn open(seed: [u8; 32], role: Role, name: &str) -> Room {
    Room::open(config(&seed, role, name), seed, NOW).unwrap()
}

#[derive(Default)]
struct Relay(Vec<(String, String)>);
impl Relay {
    fn read(&self, room: &mut Room) -> Vec<Event> {
        let from = room.view().last_seq as usize;
        let mut events = room.take_events();
        for (i, (subject, data)) in self.0.iter().enumerate().skip(from) {
            match room.receive(i as u64 + 1, subject, data, NOW) {
                Ok(more) => events.extend(more),
                Err(_) => break,
            }
        }
        events
    }
    /// Publish and read until nobody has anything left to say.
    fn settle(&mut self, rooms: &mut [&mut Room]) -> Vec<Vec<Event>> {
        let mut events = vec![vec![]; rooms.len()];
        for _ in 0..50 {
            let mut quiet = true;
            for i in 0..rooms.len() {
                events[i].extend(self.read(rooms[i]));
                if let Ok(Some(out)) = rooms[i].next(NOW) {
                    self.0.push((out.subject, out.data));
                    quiet = false;
                }
                events[i].extend(self.read(rooms[i]));
            }
            if quiet {
                return events;
            }
        }
        panic!("the room never settled");
    }
}
fn rejected(events: &[Event]) -> Vec<&str> {
    events
        .iter()
        .filter_map(|e| {
            if let Event::Rejected { reason, .. } = e {
                Some(reason.as_str())
            } else {
                None
            }
        })
        .collect()
}
fn texts(room: &Room) -> Vec<String> {
    room.view().messages.into_iter().map(|m| m.body).collect()
}
fn pair(op: &mut Room, robot: &mut Room, others: &mut [&mut Room], relay: &mut Relay) {
    let code = robot.view().pair_code.unwrap();
    let id = robot
        .view()
        .members
        .iter()
        .find(|m| m.me)
        .unwrap()
        .id
        .clone();
    op.pair(&id, &code.to_lowercase().replace('-', " "), NOW)
        .unwrap();
    let mut all = vec![op, robot];
    all.extend(others.iter_mut().map(|r| &mut **r));
    relay.settle(&mut all);
}
fn room_of_two() -> (Relay, Room, Room) {
    let (mut relay, mut op, mut robot) = (
        Relay::default(),
        open(OPERATOR, Role::Operator, "Ada"),
        open(ROBOT, Role::Hired, "Kite"),
    );
    op.admit(robot.key_package().unwrap(), NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    assert!(robot.view().joined);
    (relay, op, robot)
}

#[test]
fn two_members_talk_and_the_relay_sees_nothing() {
    let (mut relay, mut op, mut robot) = room_of_two();
    op.send(Kind::Instruction, r#"{"text":"use the north door"}"#, NOW)
        .unwrap();
    robot
        .send(Kind::Status, r#"{"text":"on my way"}"#, NOW)
        .unwrap();
    let events = relay.settle(&mut [&mut op, &mut robot]);
    assert!(events.iter().all(|e| rejected(e).is_empty()), "{events:?}");
    assert_eq!(texts(&op).len(), 2);
    assert_eq!(texts(&op), texts(&robot));
    assert_eq!(
        op.receipt(NOW).unwrap().head,
        robot.receipt(NOW).unwrap().head
    );
    for (_, data) in &relay.0 {
        let envelope: serde_json::Value = serde_json::from_str(data).unwrap();
        let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD
            .decode(envelope["data"].as_str().unwrap())
            .unwrap();
        for secret in ["north door", "on my way", "Ada", "Kite"] {
            assert!(
                !raw.windows(secret.len()).any(|w| w == secret.as_bytes()),
                "the relay can read “{secret}”"
            );
        }
    }
}

#[test]
fn private_data_waits_for_pairing_and_the_label_is_honest() {
    let (mut relay, mut op, mut robot) = room_of_two();
    assert!(matches!(
        robot.send(Kind::Location, r#"{"x":1}"#, NOW),
        Err(Error::NotPaired(_))
    ));
    assert!(matches!(
        op.send(Kind::Cargo, r#"{"text":"insulin"}"#, NOW),
        Err(Error::NotPaired(_))
    ));
    let seen = op.view().members.into_iter().find(|m| !m.me).unwrap();
    assert!(!seen.paired && seen.asks_code);
    pair(&mut op, &mut robot, &mut [], &mut relay);
    assert_eq!(op.view().private_blocked, None);
    assert_eq!(robot.view().private_blocked, None);
    robot.send(Kind::Location, r#"{"x":1}"#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    assert_eq!(texts(&op), [r#"{"x":1}"#]);
}

#[test]
fn a_wrong_code_does_not_pair_and_five_make_a_new_one() {
    let (mut relay, mut op, mut robot) = room_of_two();
    let id = agent_ids(&public_key(&ROBOT))[0].clone();
    let first = robot.view().pair_code.unwrap();
    assert!(op.pair(&id, "short", NOW).is_err());
    for _ in 0..5 {
        op.pair(&id, "AAAAA-AAAAA-AAAAA-AAAAA", NOW).unwrap();
        let events = relay.settle(&mut [&mut op, &mut robot]);
        assert!(
            events
                .iter()
                .all(|e| e.iter().any(|e| matches!(e, Event::PairingFailed { .. }))),
            "{events:?}"
        );
    }
    assert!(op.view().private_blocked.is_some() && robot.view().private_blocked.is_some());
    assert_ne!(robot.view().pair_code.unwrap(), first);
}

/// The attack pairing exists for: RoboMesh itself signs a badge for its own key, and sits between.
#[test]
fn a_lying_server_in_the_middle_cannot_get_paired() {
    let (mut near, mut far) = (Relay::default(), Relay::default());
    let mut op = open(OPERATOR, Role::Operator, "Ada");
    let mut robot = open(ROBOT, Role::Hired, "Kite");
    let mut fake_robot = open([66; 32], Role::Hired, "Kite");
    let mut fake_op = open([67; 32], Role::Operator, "Ada");
    op.admit(fake_robot.key_package().unwrap(), NOW).unwrap();
    fake_op.admit(robot.key_package().unwrap(), NOW).unwrap();
    near.settle(&mut [&mut op, &mut fake_robot]);
    far.settle(&mut [&mut fake_op, &mut robot]);
    // The badge is all it takes to be let in, which is why the room says "not paired".
    assert!(fake_robot.view().joined && robot.view().joined);
    // The owner reads the real robot's code to the operator. The proof reaches the server, not the robot,
    // and it covers the wrong keys. The fake robot cannot answer.
    let code = robot.view().pair_code.unwrap();
    let fake_id = agent_ids(&public_key(&[66; 32]))[0].clone();
    op.pair(&fake_id, &code, NOW).unwrap();
    near.settle(&mut [&mut op, &mut fake_robot]);
    assert!(op.view().private_blocked.is_some());
    assert!(matches!(
        op.send(Kind::Location, "{}", NOW),
        Err(Error::NotPaired(_))
    ));
}

#[test]
fn a_helper_reads_only_from_when_it_joined_until_it_is_removed() {
    let (mut relay, mut op, mut robot) = room_of_two();
    pair(&mut op, &mut robot, &mut [], &mut relay);
    op.send(Kind::Note, r#""before""#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    let epoch = op.view().epoch;

    let mut helper = open(HELPER, Role::Helper, "Reef");
    op.admit(helper.key_package().unwrap(), NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot, &mut helper]);
    assert!(op.view().epoch > epoch);
    // An unpaired helper pauses private data for everyone, not only for itself.
    assert!(robot.send(Kind::Location, "{}", NOW).is_err());
    assert!(op.send(Kind::Location, "{}", NOW).is_err());
    pair(&mut op, &mut helper, &mut [&mut robot], &mut relay);
    // The hired robot and the helper trust each other through the operator.
    assert_eq!(robot.view().private_blocked, None);
    assert_eq!(helper.view().private_blocked, None);
    op.send(Kind::Note, r#""during""#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot, &mut helper]);

    let helper_id = agent_ids(&public_key(&HELPER))[0].clone();
    op.remove(&helper_id, NOW).unwrap();
    op.send(Kind::Note, r#""after""#, NOW).unwrap();
    // It still has old keys and tries to speak with them, late.
    helper.send(Kind::Note, r#""ghost""#, NOW).unwrap();
    let ghost = helper.next(NOW).unwrap().unwrap();
    let events = relay.settle(&mut [&mut op, &mut robot]);
    assert!(rejected(&events[1]).is_empty());
    relay.0.push((ghost.subject, ghost.data));
    for events in relay.settle(&mut [&mut op, &mut robot]) {
        assert!(
            rejected(&events)[0].contains("no longer in the room"),
            "{events:?}"
        );
    }
    let last = relay.settle(&mut [&mut helper]);
    assert!(last[0].contains(&Event::Removed));
    assert_eq!(texts(&robot), [r#""before""#, r#""during""#, r#""after""#]);
    assert!(helper.view().closed.is_some());
    assert!(!relay.0.is_empty() && texts(&helper).is_empty());
}

#[test]
fn only_real_badges_get_in() {
    let mut op = open(OPERATOR, Role::Operator, "Ada");
    // Signed by someone else
    let forged = Config {
        mesh_key: public_key(&[8; 32]),
        badge: badge_by(&[8; 32], &ROBOT, Role::Hired, "Kite"),
        paired: BTreeSet::new(),
    };
    let robot = Room::open(forged, ROBOT, NOW).unwrap();
    assert!(
        op.admit(robot.key_package().unwrap(), NOW)
            .unwrap_err()
            .to_string()
            .contains("not signed by RoboMesh")
    );
    // Out of date
    let robot = open(ROBOT, Role::Hired, "Kite");
    assert!(
        op.admit(robot.key_package().unwrap(), NOW + 600_000)
            .is_err()
    );
    // A second operator
    let other = open([5; 32], Role::Operator, "Eve");
    assert!(other.key_package().is_none());
    // Someone else's badge
    assert!(Room::open(config(&ROBOT, Role::Hired, "Kite"), HELPER, NOW).is_err());
    // A robot id that is not the hash of its key, even signed by RoboMesh
    let mut badge = badge_by(&MESH, &ROBOT, Role::Hired, "Kite");
    badge.id = agent_ids(&public_key(&HELPER))[0].clone();
    badge.sig = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
        SigningKey::from_bytes(&MESH)
            .sign(badge.text().unwrap().as_bytes())
            .to_bytes(),
    );
    assert!(
        badge
            .check(&public_key(&MESH), "rm_1", &public_key(&ROBOT))
            .is_err()
    );
}

#[test]
fn tampering_replays_and_junk_are_refused_and_the_room_goes_on() {
    let (mut relay, mut op, mut robot) = room_of_two();
    robot.send(Kind::Status, r#""one""#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    let (subject, data) = relay.0.last().unwrap().clone();
    relay.0.push((subject.clone(), data.clone())); // replayed
    let mut envelope: serde_json::Value = serde_json::from_str(&data).unwrap();
    let text = envelope["data"].as_str().unwrap().to_string();
    let middle = text.len() - 40;
    let swap = if &text[middle..=middle] == "A" {
        "B"
    } else {
        "A"
    };
    envelope["data"] = format!("{}{swap}{}", &text[..middle], &text[middle + 1..]).into();
    relay.0.push((subject.clone(), envelope.to_string())); // changed
    relay.0.push((subject, "junk".into()));
    relay.0.push(("room.rm_1.control".into(), data)); // not a change of members
    let events = relay.read(&mut op);
    assert_eq!(rejected(&events).len(), 4, "{events:?}");
    relay.read(&mut robot);
    robot.send(Kind::Status, r#""two""#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    assert_eq!(texts(&op), [r#""one""#, r#""two""#]);
}

#[test]
fn robots_cannot_give_instructions_or_change_members() {
    let (_, _, mut robot) = room_of_two();
    let helper = open(HELPER, Role::Helper, "Reef");
    assert!(robot.send(Kind::Instruction, "{}", NOW).is_err());
    assert!(robot.admit(helper.key_package().unwrap(), NOW).is_err());
    assert!(robot.remove("operator", NOW).is_err());
}

#[test]
fn a_crash_at_any_point_loses_and_repeats_nothing() {
    let (mut relay, op, mut robot) = room_of_two();
    robot.send(Kind::Status, r#""kept""#, NOW).unwrap();
    let out = robot.next(NOW).unwrap().unwrap();
    // Saved, then the power goes, before or after it was published.
    let mut robot = Room::restore(&robot.save().unwrap(), ROBOT).unwrap();
    assert_eq!(
        robot.next(NOW).unwrap().unwrap(),
        out,
        "the same bytes again, not new ones under the same key"
    );
    relay.0.push((out.subject.clone(), out.data.clone()));
    let mut robot2 = Room::restore(&robot.save().unwrap(), ROBOT).unwrap();
    let again = robot2.next(NOW).unwrap().unwrap();
    relay.0.push((again.subject, again.data));
    let mut op = Room::restore(&op.save().unwrap(), OPERATOR).unwrap();
    relay.settle(&mut [&mut op, &mut robot2]);
    assert_eq!(texts(&op), [r#""kept""#]);
    assert_eq!(texts(&robot2), [r#""kept""#]);
    assert_eq!(
        op.receipt(NOW).unwrap().head,
        robot2.receipt(NOW).unwrap().head
    );
    assert!(
        Room::restore(&op.save().unwrap(), ROBOT).is_err(),
        "another key opened a saved room"
    );
}

#[test]
fn an_operator_crash_in_the_middle_of_letting_someone_in() {
    let mut relay = Relay::default();
    let (mut op, mut robot) = (
        open(OPERATOR, Role::Operator, "Ada"),
        open(ROBOT, Role::Hired, "Kite"),
    );
    op.admit(robot.key_package().unwrap(), NOW).unwrap();
    let out = op.next(NOW).unwrap().unwrap();
    relay.0.push((out.subject, out.data));
    let mut op = Room::restore(&op.save().unwrap(), OPERATOR).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    op.send(Kind::Note, r#""hi""#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    assert_eq!(texts(&robot), [r#""hi""#]);
}

#[test]
fn a_robot_that_lost_its_keys_or_missed_a_change_gets_back_in() {
    let (mut relay, mut op, mut robot) = room_of_two();
    // Missed: the relay drops the change that let a helper in.
    let mut helper = open(HELPER, Role::Helper, "Reef");
    op.admit(helper.key_package().unwrap(), NOW).unwrap();
    relay.settle(&mut [&mut op, &mut helper]);
    op.send(Kind::Note, r#""missed""#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut helper]);
    let start = robot.view().last_seq;
    let mut events = vec![];
    for (i, (subject, data)) in relay.0.iter().enumerate().skip(start as usize + 1) {
        events.extend(robot.receive(i as u64 + 1, subject, data, NOW).unwrap());
    }
    assert!(
        events
            .iter()
            .any(|e| matches!(e, Event::Gap { missing: 1 }))
            && events.contains(&Event::Lost),
        "{events:?}"
    );
    robot
        .rejoin(badge_by(&MESH, &ROBOT, Role::Hired, "Kite"), NOW)
        .unwrap();
    op.admit(robot.key_package().unwrap(), NOW).unwrap();
    relay.settle(&mut [&mut op, &mut helper, &mut robot]);
    assert!(robot.view().joined);
    assert_eq!(op.view().members.len(), 3);

    // Lost: started from nothing, with only its identity key.
    let mut robot = open(ROBOT, Role::Hired, "Kite");
    op.admit(robot.key_package().unwrap(), NOW).unwrap();
    op.admit(robot.key_package().unwrap(), NOW).unwrap(); // asking twice changes nothing
    relay.settle(&mut [&mut op, &mut helper, &mut robot]);
    op.send(Kind::Note, r#""back""#, NOW).unwrap();
    relay.settle(&mut [&mut op, &mut helper, &mut robot]);
    assert_eq!(texts(&robot), [r#""back""#]);
    assert_eq!(op.view().members.len(), 3);
}

#[test]
fn a_robot_that_waited_past_its_badge_gets_in_with_a_new_one() {
    let (mut relay, mut op, mut robot) = (
        Relay::default(),
        open(OPERATOR, Role::Operator, "Ada"),
        open(ROBOT, Role::Hired, "Kite"),
    );
    robot.send(Kind::Status, r#""waiting""#, NOW).unwrap();
    let old = robot.key_package().unwrap().to_string();
    let later = NOW + 900_000;
    assert!(op.admit(&old, later).is_err());
    let mut badge = badge_by(&MESH, &ROBOT, Role::Hired, "Kite");
    badge.join_by = later + 600_000;
    badge.sig = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(
        SigningKey::from_bytes(&MESH)
            .sign(badge.text().unwrap().as_bytes())
            .to_bytes(),
    );
    robot.rejoin(badge, later).unwrap();
    op.admit(robot.key_package().unwrap(), later).unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    assert_eq!(texts(&op), [r#""waiting""#]);
    assert!(
        robot
            .rejoin(badge_by(&[8; 32], &ROBOT, Role::Hired, "Kite"), later)
            .is_err()
    );
}

#[test]
fn queued_offline_then_sent_in_order_after_the_keys_changed() {
    let (mut relay, mut op, mut robot) = room_of_two();
    for i in 0..5 {
        robot.send(Kind::Status, &i.to_string(), NOW).unwrap();
    }
    let first = robot.next(NOW).unwrap().unwrap(); // encrypted with the old keys, not delivered yet
    let mut helper = open(HELPER, Role::Helper, "Reef");
    op.admit(helper.key_package().unwrap(), NOW).unwrap();
    relay.settle(&mut [&mut op, &mut helper]);
    relay.0.push((first.subject, first.data));
    relay.settle(&mut [&mut op, &mut robot, &mut helper]);
    assert_eq!(texts(&op), ["0", "1", "2", "3", "4"]);
    assert_eq!(texts(&helper), ["1", "2", "3", "4"]);
}

#[test]
fn a_private_message_queued_before_a_stranger_came_in_is_dropped() {
    let (mut relay, mut op, mut robot) = room_of_two();
    pair(&mut op, &mut robot, &mut [], &mut relay);
    robot.send(Kind::Camera, r#""img""#, NOW).unwrap(); // offline
    let mut helper = open(HELPER, Role::Helper, "Reef");
    op.admit(helper.key_package().unwrap(), NOW).unwrap();
    relay.settle(&mut [&mut op, &mut helper]);
    let events = relay.settle(&mut [&mut robot, &mut op, &mut helper]);
    assert!(
        events[0].iter().any(|e| matches!(e, Event::Dropped { .. })),
        "{events:?}"
    );
    assert!(texts(&op).is_empty() && texts(&helper).is_empty());
}

#[test]
fn keys_end_with_the_job() {
    let (relay, mut op, mut robot) = room_of_two();
    let late = NOW + 3_600_000;
    assert!(matches!(
        robot.send(Kind::Status, "1", late),
        Err(Error::Closed(_))
    ));
    assert!(matches!(op.next(late), Err(Error::Closed(_))));
    let saved = String::from_utf8(robot.save().unwrap()).unwrap();
    assert!(
        saved.contains(r#""mls":[]"#),
        "keys are still in the saved room"
    );
    let mut robot = Room::restore(saved.as_bytes(), ROBOT).unwrap();
    assert!(
        robot
            .receive(99, &relay.0[0].0, &relay.0[0].1, NOW)
            .is_err()
    );
}

#[test]
fn pairing_is_remembered_for_the_next_job() {
    let (mut relay, mut op, mut robot) = room_of_two();
    pair(&mut op, &mut robot, &mut [], &mut relay);
    let mut op2 = Room::open(
        Config {
            paired: op.view().paired,
            ..config(&OPERATOR, Role::Operator, "Ada")
        },
        OPERATOR,
        NOW,
    )
    .unwrap();
    let mut robot2 = Room::open(
        Config {
            paired: robot.view().paired,
            ..config(&ROBOT, Role::Hired, "Kite")
        },
        ROBOT,
        NOW,
    )
    .unwrap();
    op2.admit(robot2.key_package().unwrap(), NOW).unwrap();
    Relay::default().settle(&mut [&mut op2, &mut robot2]);
    assert_eq!(
        (op2.view().private_blocked, robot2.view().private_blocked),
        (None, None)
    );
}

#[test]
fn a_dispute_bundle_opens_only_for_the_reviewer_and_shows_what_was_held_back() {
    let (mut relay, mut op, mut robot) = room_of_two();
    let shown = op
        .send(Kind::Instruction, r#""leave it at the dock""#, NOW)
        .unwrap();
    robot
        .send(Kind::Status, r#""left at the gate""#, NOW)
        .unwrap();
    relay.settle(&mut [&mut op, &mut robot]);
    let receipt = robot.receipt(NOW).unwrap();
    assert!(verify_receipt(&receipt));
    assert!(!verify_receipt(&Receipt {
        count: 9,
        ..receipt.clone()
    }));
    op.close("the job is done.", true);
    let reviewer = DisputeKey::generate().unwrap();
    let sealed = op
        .bundle(&BTreeSet::from([shown]), &reviewer.public_key, NOW)
        .unwrap();
    assert!(!sealed.contains("dock"));
    let opened = open_bundle(&reviewer.private_key, &sealed).unwrap();
    assert_eq!((opened.messages.len(), opened.withheld), (1, 1));
    // The robot's own receipt agrees with what the operator handed over.
    assert_eq!(opened.receipt.head, receipt.head);
    assert!(open_bundle(&DisputeKey::generate().unwrap().private_key, &sealed).is_err());
}

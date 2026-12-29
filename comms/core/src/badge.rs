use openmls::prelude::{BasicCredential, Credential};
use serde::{Deserialize, Serialize};

use crate::crypto::{agent_ids, lines, verify};
use crate::{Result, refused};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    /// Posted the job. Creates the room and is the only one who can change its members.
    Operator,
    /// Won the job.
    Hired,
    /// Won part of it from the hired robot, and was let in by the operator.
    Helper,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Role::Operator => "operator",
            Role::Hired => "hired",
            Role::Helper => "helper",
        }
    }
}

/// RoboMesh's word that a key belongs to someone on this job, signed with the mesh key. It is the
/// member's MLS credential, so everyone in the room checks everyone else's.
///
/// A badge is only as honest as the server that signed it. Pairing is what removes that trust.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Badge {
    pub room: String,
    pub role: Role,
    pub id: String,
    pub name: String,
    pub key: String,
    /// Unix ms. The operator will not let anyone in with a badge older than this.
    pub join_by: i64,
    /// Unix ms. When the room ends, whatever else happens.
    pub until: i64,
    pub sig: String,
}

impl Badge {
    /// What the mesh key signs.
    pub fn text(&self) -> Result<String> {
        let (join_by, until) = (self.join_by.to_string(), self.until.to_string());
        lines(&[
            "robomesh/1 badge",
            &self.room,
            self.role.as_str(),
            &self.id,
            &self.name,
            &self.key,
            &join_by,
            &until,
        ])
    }

    /// Is this badge real, for this room, and for a member holding `leaf_key`?
    pub fn check(&self, mesh_key: &str, room: &str, leaf_key: &str) -> Result<()> {
        if self.room != room {
            return refused("The badge is for another room.");
        }
        if self.key != leaf_key {
            return refused("The badge is for another key.");
        }
        if !verify(mesh_key, &self.text()?, &self.sig) {
            return refused("The badge is not signed by RoboMesh.");
        }
        // A robot's id is the hash of its key, so this holds even if RoboMesh is lying.
        if self.role != Role::Operator && !agent_ids(&self.key).contains(&self.id) {
            return refused("The robot's id does not belong to its key.");
        }
        Ok(())
    }

    pub(crate) fn credential(&self) -> Credential {
        BasicCredential::new(serde_json::to_vec(self).expect("a badge is plain data")).into()
    }
    pub(crate) fn from_credential(credential: &Credential) -> Result<Badge> {
        BasicCredential::try_from(credential.clone())
            .ok()
            .and_then(|c| serde_json::from_slice(c.identity()).ok())
            .map_or_else(|| refused("A member has no readable badge."), Ok)
    }
}

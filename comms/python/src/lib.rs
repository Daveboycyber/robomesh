//! The room itself for Python, for programs that carry the messages themselves. Most robots want
//! `robomesh.py` instead, which leaves connections and restarts to robomesh-robot.

use std::collections::BTreeSet;

use ::robomesh_room::{Error, Kind, Room};
use pyo3::create_exception;
use pyo3::exceptions::PyException;
use pyo3::prelude::*;
use serde::Serialize;

create_exception!(robomesh_room, RoomError, PyException);
create_exception!(robomesh_room, RoomClosed, RoomError);
create_exception!(robomesh_room, NotPaired, RoomError);

fn fail(error: Error) -> PyErr {
    let text = error.to_string();
    match error {
        Error::Closed(_) => RoomClosed::new_err(text),
        Error::NotPaired(_) => NotPaired::new_err(text),
        _ => RoomError::new_err(text),
    }
}
fn json(value: &impl Serialize) -> PyResult<String> {
    serde_json::to_string(value).map_err(|e| RoomError::new_err(e.to_string()))
}
fn read<T: serde::de::DeserializeOwned>(text: &str) -> PyResult<T> {
    serde_json::from_str(text).map_err(|e| RoomError::new_err(e.to_string()))
}

/// Objects cross as JSON text. Times are Unix milliseconds.
#[pyclass(name = "Room")]
struct PyRoom(Room);

#[pymethods]
impl PyRoom {
    #[staticmethod]
    fn open(config: &str, identity: [u8; 32], now: i64) -> PyResult<Self> {
        Room::open(read(config)?, identity, now)
            .map(PyRoom)
            .map_err(fail)
    }
    #[staticmethod]
    fn restore(saved: &[u8], identity: [u8; 32]) -> PyResult<Self> {
        Room::restore(saved, identity).map(PyRoom).map_err(fail)
    }
    fn save(&self) -> PyResult<Vec<u8>> {
        self.0.save().map_err(fail)
    }
    fn key_package(&self) -> Option<String> {
        self.0.key_package().map(Into::into)
    }
    fn rejoin(&mut self, badge: &str, now: i64) -> PyResult<()> {
        self.0.rejoin(read(badge)?, now).map_err(fail)
    }
    fn send(&mut self, kind: &str, body: &str, now: i64) -> PyResult<String> {
        self.0
            .send(Kind::parse(kind).map_err(fail)?, body, now)
            .map_err(fail)
    }
    fn next(&mut self, now: i64) -> PyResult<Option<String>> {
        self.0
            .next(now)
            .map_err(fail)?
            .map(|out| json(&out))
            .transpose()
    }
    fn receive(&mut self, seq: u64, subject: &str, data: &str, now: i64) -> PyResult<String> {
        json(&self.0.receive(seq, subject, data, now).map_err(fail)?)
    }
    fn view(&self) -> PyResult<String> {
        json(&self.0.view())
    }
    fn receipt(&self, now: i64) -> PyResult<String> {
        json(&self.0.receipt(now).map_err(fail)?)
    }
    fn bundle(&self, show: BTreeSet<String>, reviewer: &str, now: i64) -> PyResult<String> {
        self.0.bundle(&show, reviewer, now).map_err(fail)
    }
    fn close(&mut self, reason: &str, keep_messages: bool) {
        self.0.close(reason, keep_messages);
    }
}

#[pyfunction]
fn public_key(identity: [u8; 32]) -> String {
    ::robomesh_room::public_key(&identity)
}

#[pymodule]
fn robomesh_room(m: &Bound<'_, PyModule>) -> PyResult<()> {
    m.add_class::<PyRoom>()?;
    m.add_function(wrap_pyfunction!(public_key, m)?)?;
    m.add("RoomError", m.py().get_type::<RoomError>())?;
    m.add("RoomClosed", m.py().get_type::<RoomClosed>())?;
    m.add("NotPaired", m.py().get_type::<NotPaired>())
}

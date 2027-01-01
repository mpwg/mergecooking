// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
enum Request {
    New {
        now: u64,
    },
    Act {
        state: State,
        action: Action,
        now: u64,
    },
    Valid {
        state: State,
    },
}

fn respond(bytes: &[u8]) -> Vec<u8> {
    let out = match serde_json::from_slice::<Request>(bytes) {
        Ok(Request::New { now }) if now <= MAX_TIME => serde_json::to_vec(&State::new(now)),
        Ok(Request::Valid { state }) => serde_json::to_vec(&state.valid()),
        Ok(Request::Act { state, action, now }) if state.valid() => {
            match state.apply(action, now) {
                Ok(next) => serde_json::to_vec(&serde_json::json!({"state":next,"error":null})),
                Err(error) => serde_json::to_vec(&serde_json::json!({"error":error})),
            }
        }
        _ => return b"false".to_vec(),
    };
    out.unwrap_or_else(|_| b"false".to_vec())
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use std::cell::RefCell;

    // One instance-local buffer. Host borrows the byte range only until the
    // next call. Rust owns the backing allocation for the entire exchange.
    thread_local! { static IO:RefCell<Vec<u8>>=const{RefCell::new(Vec::new())}; }

    #[unsafe(no_mangle)]
    pub extern "C" fn kitchen_input(length: u32) -> *mut u8 {
        if length > 262144 {
            return std::ptr::null_mut();
        }
        IO.with_borrow_mut(|bytes| {
            bytes.resize(length as usize, 0);
            bytes.as_mut_ptr()
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn kitchen_run() -> *const u8 {
        IO.with_borrow_mut(|bytes| {
            *bytes = super::respond(bytes);
            bytes.as_ptr()
        })
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn kitchen_length() -> u32 {
        IO.with_borrow(|bytes| bytes.len() as u32)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn wire_roundtrip_rejects_bad_snapshots_and_preserves_umlauts() {
        fn send(value: serde_json::Value) -> serde_json::Value {
            serde_json::from_slice(&respond(&serde_json::to_vec(&value).unwrap())).unwrap()
        }
        let state = send(json!({"type":"new","now":0}));
        assert_eq!(state["orders"][0]["items"][0], "Brötchen");
        assert_eq!(send(json!({"type":"valid","state":state})), true);
        let mut next = send(
            json!({"type":"act","state":state,"action":{"type":"produce","source":"Kornkorb"},"now":1}),
        );
        assert_eq!(next["state"]["board"][1], "Ähre");
        next["state"]["board"] = json!([]);
        assert_eq!(send(json!({"type":"valid","state":next["state"]})), false);
    }
}

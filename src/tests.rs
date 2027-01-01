// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;
use serde_json::json;

#[test]
fn first_order_consumes_exactly_one_ready_roll() {
    let mut game = State::new(0);
    for _ in 0..4 {
        apply(&mut game, json!({"type":"produce","source":"Kornkorb"}), 0);
    }
    assert_eq!(game.sources["Kornkorb"].charges, 2);
    for (from, to) in [(1, 6), (8, 13), (6, 13), (13, 31)] {
        apply(&mut game, json!({"type":"move","from":from,"to":to}), 0);
    }
    apply(
        &mut game,
        json!({"type":"cook","device":"Ofen","recipe":"Brötchen"}),
        0,
    );
    let serve = json!({"type":"serve","id":1});
    assert_eq!(act(&mut game, serve.clone(), 7999), Err("notReady"));
    apply(&mut game, serve.clone(), 8000);
    assert_eq!(game.coins, 4);
    assert_eq!(game.orders[0].items, ["Käsestulle"]);
    assert_eq!(act(&mut game, serve, 8000), Err("order"));
    assert_eq!(game.coins, 4);
}
fn act(game: &mut State, action: serde_json::Value, now: u64) -> Result<(), &'static str> {
    let next = game.apply(serde_json::from_value(action).unwrap(), now)?;
    *game = next;
    Ok(())
}
fn apply(game: &mut State, action: serde_json::Value, now: u64) {
    act(game, action.clone(), now).unwrap_or_else(|e| panic!("{action}: {e}"));
}

#[test]
fn independent_refills_respect_order_and_capacity() {
    let mut game = State::new(0);
    for now in [0, 1000, 2000, 3000, 4000, 5000] {
        apply(
            &mut game,
            json!({"type":"produce","source":"Kornkorb"}),
            now,
        );
    }
    assert_eq!(
        act(
            &mut game,
            json!({"type":"produce","source":"Kornkorb"}),
            5999
        ),
        Err("empty")
    );
    assert_eq!(game.board[1].as_deref(), Some("Ähre"));
    apply(
        &mut game,
        json!({"type":"configure","source":"Obstkiste","item":"Erdbeere"}),
        5999,
    );
    apply(
        &mut game,
        json!({"type":"produce","source":"Obstkiste"}),
        5999,
    );
    apply(&mut game, json!({"type":"tick"}), 6000);
    assert_eq!(game.sources["Kornkorb"].charges, 1);
    assert_eq!(game.sources["Obstkiste"].charges, 5);
    apply(&mut game, json!({"type":"tick"}), 1);
    assert_eq!(game.now, 6000);
    apply(&mut game, json!({"type":"tick"}), 9_999_999);
    assert_eq!(game.sources["Kornkorb"].charges, 6);
    assert_eq!(game.sources["Kornkorb"].next_at, None);
    apply(
        &mut game,
        json!({"type":"produce","source":"Kornkorb"}),
        10_000_000,
    );
    assert_eq!(game.sources["Kornkorb"].next_at, Some(10_006_000));
}

#[test]
fn blocked_touch_does_not_spend_or_replace_anything() {
    let mut game = State::new(0);
    for cell in &mut game.board {
        cell.get_or_insert("Apfel".into());
    }
    assert_eq!(
        act(
            &mut game,
            json!({"type":"produce","source":"Milchkanne"}),
            0
        ),
        Err("full")
    );
    assert_eq!(
        act(&mut game, json!({"type":"move","from":0,"to":11}), 0),
        Err("incompatible")
    );
    assert_eq!(
        act(&mut game, json!({"type":"move","from":11,"to":0}), 0),
        Err("locked")
    );
    assert_eq!(game.sources["Milchkanne"].charges, 6);
    assert_eq!(game.board[0].as_deref(), Some("Apfel"));
    apply(&mut game, json!({"type":"move","from":0,"to":48}), 0);
    apply(&mut game, json!({"type":"move","from":48,"to":1}), 0);
    assert_eq!(game.board[1].as_deref(), Some("Apfelstücke"));
    assert_eq!(game.storage[0], None);
}

#[test]
fn cooking_is_explicit_and_inputs_can_be_rearranged() {
    let mut game = State::new(0);
    for (i, s) in ["Teig", "Milch", "Apfelstücke", "Ähre"]
        .into_iter()
        .enumerate()
    {
        game.board[i] = Some(s.into());
    }
    for i in [1, 0] {
        apply(&mut game, json!({"type":"move","from":i,"to":31}), 0);
    }
    assert_eq!(
        act(
            &mut game,
            json!({"type":"cook","device":"Ofen","recipe":"Brötchen"}),
            0
        ),
        Err("incompatible")
    );
    assert_eq!(
        act(
            &mut game,
            json!({"type":"unload","device":"Ofen","index":0,"to":3}),
            0
        ),
        Err("incompatible")
    );
    apply(
        &mut game,
        json!({"type":"unload","device":"Ofen","index":0,"to":2}),
        0,
    );
    assert_eq!(game.board[2].as_deref(), Some("Milch"));
    apply(
        &mut game,
        json!({"type":"cook","device":"Ofen","recipe":"Apfelstrudel"}),
        0,
    );
    assert_eq!(
        act(
            &mut game,
            json!({"type":"collect","device":"Ofen","to":49}),
            9999
        ),
        Err("notReady")
    );
    apply(
        &mut game,
        json!({"type":"collect","device":"Ofen","to":49}),
        10000,
    );
    assert_eq!(game.storage[1].as_deref(), Some("Apfelstrudel"));
}

#[test]
fn undo_expires_only_after_a_successful_move() {
    let mut game = State::new(0);
    apply(
        &mut game,
        json!({"type":"produce","source":"Milchkanne"}),
        0,
    );
    apply(&mut game, json!({"type":"discard","slot":5}), 0);
    apply(&mut game, json!({"type":"tick"}), 3000);
    assert!(act(&mut game, json!({"type":"discard","slot":31}), 3000).is_err());
    apply(&mut game, json!({"type":"undo"}), 3000);
    assert_eq!(game.board[5].as_deref(), Some("Milch"));
    apply(&mut game, json!({"type":"discard","slot":5}), 3000);
    apply(
        &mut game,
        json!({"type":"produce","source":"Kornkorb"}),
        3000,
    );
    assert!(game.undo.is_none());
}

#[test]
fn catalogue_has_producible_items_and_rejects_impossible_recipes() {
    assert_eq!(CATALOG.validate(), Ok(()));
    for (field, value, error) in [
        (1, json!("Teig"), "duplicate"),
        (3, json!(["missing"]), "unknown"),
        (3, json!(["Brötchen"]), "cycle"),
        (3, json!(["Beerenpüree"]), "locked"),
        (2, json!("Topf"), "device"),
    ] {
        let mut data: serde_json::Value =
            serde_json::from_str(include_str!("../web/catalog.json")).unwrap();
        data["dishes"][0][field] = value;
        let catalog: crate::catalog::Catalog = serde_json::from_value(data).unwrap();
        assert_eq!(catalog.validate(), Err(error));
    }
}

#[path = "campaign_tests.rs"]
mod campaign;

#[test]
fn damaged_snapshots_are_detected_before_resuming() {
    let game = State::new(1_000);
    let initial = serde_json::to_value(game).unwrap();
    let mut accepted = Vec::new();
    for (field, change) in [
        ("/board/0", json!("missing")),
        ("/board/0", json!("Topf")),
        ("/board/0", json!("Tomate")),
        ("/board/7", json!(null)),
        ("/board/2", json!("Ofen")),
        ("/storage/1", json!("Kornkorb")),
        ("/sources/Kornkorb/item", json!("Milch")),
        ("/sources/Kornkorb/charges", json!(1)),
        ("/sources/Kornkorb/nextAt", json!(7000)),
        ("/sources/Kornkorb/capacity", json!(8)),
        ("/devices/Ofen/inputs", json!(["Milch", "Milch"])),
        ("/devices/Ofen/inputs", json!(["Ähre"])),
        ("/devices/Ofen/recipe", json!("Brötchen")),
        ("/devices/Ofen/ready", json!(true)),
        ("/devices/Ofen/readyAt", json!(0)),
        ("/orders/0/id", json!(9)),
        ("/orders/0/items/0", json!("Croûtons")),
        ("/orders/0/reward", json!(33)),
        ("/orders/0/final", json!(true)),
        ("/stage", json!(2)),
        ("/levels", json!([0, 5, 0])),
        ("/pending", json!(["Mixer"])),
        ("/reserved", json!("Teig")),
        ("/tutorials", json!(["Mixer"])),
        ("/decorated/0", json!(true)),
        ("/challenge/progress", json!(["3"])),
        ("/undo", json!({"slot":7,"item":"Teig"})),
        ("/served", json!(["Beerenpüree"])),
        ("/nextId", json!(u32::MAX)),
        ("/now", json!(u64::MAX)),
    ] {
        let mut modified = initial.clone();
        *modified.pointer_mut(field).unwrap() = change;
        if serde_json::from_value::<State>(modified).is_ok_and(|s| s.valid()) {
            accepted.push(field);
        }
    }
    assert!(
        accepted.is_empty(),
        "Accepted invalid values for {accepted:?}"
    );
}

#[test]
fn source_and_device_deadlines_round_trip_in_long_games() {
    let now = 1_801_235_346_789;
    let mut s = State::new(now);
    apply(&mut s, json!({"type":"produce","source":"Kornkorb"}), now);
    s.storage[1] = Some("Teig".to_owned());
    apply(&mut s, json!({"type":"move","from":49,"to":31}), now + 8);
    apply(
        &mut s,
        json!({"type":"cook","recipe":"Brötchen","device":"Ofen"}),
        now + 15,
    );
    let restored: State = serde_json::from_slice(&serde_json::to_vec(&s).unwrap()).unwrap();
    assert!(restored.valid());
    let mut corrupt = restored.clone();
    corrupt.devices.get_mut("Ofen").unwrap().ready_at = Some(now + 12000);
    assert!(!corrupt.valid());
    let mut corrupt = restored.clone();
    corrupt.sources.get_mut("Kornkorb").unwrap().next_at = Some(now - 1000);
    assert!(!corrupt.valid());
    let resumed = restored.apply(Action::Tick, now + 86_400_000).unwrap();
    assert!(resumed.valid());
    assert_eq!(resumed.devices["Ofen"].ready_at, Some(now + 8015));
    assert!(resumed.devices["Ofen"].ready);
    assert_eq!(resumed.sources["Kornkorb"].next_at, None);
}

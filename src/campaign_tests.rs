// SPDX-License-Identifier: AGPL-3.0-or-later

use super::*;

// Isolate the campaign economy from kitchen timing using prepared dishes.
fn deliver(s: &mut State, id: u32) {
    let foods = s.orders.iter().find(|o| o.id == id).unwrap().items.clone();
    for food in foods {
        *s.storage.iter_mut().find(|v| v.is_none()).unwrap() = Some(food);
    }
    apply(s, json!({"type":"serve","id":id}), s.now);
}
fn start() -> State {
    let mut s = State::new(0);
    deliver(&mut s, 1);
    deliver(&mut s, 2);
    s
}
fn finish_room(s: &mut State) {
    let stage = s.stage;
    for level in 1..=5 {
        apply(
            s,
            json!({"type":"upgrade","stage":stage,"level":level}),
            s.now,
        );
    }
}

#[test]
fn first_display_costs_both_tutorial_rewards() {
    let mut s = State::new(0);
    deliver(&mut s, 1);
    let buy = json!({"type":"upgrade","stage":1,"level":1});
    assert_eq!(act(&mut s, buy.clone(), 0), Err("funds"));
    deliver(&mut s, 2);
    assert_eq!(s.coins, 11);
    assert_eq!(s.orders.len(), 2);
    apply(&mut s, buy.clone(), 0);
    assert_eq!(s.coins, 0);
    assert!(act(&mut s, buy, 0).is_err());
    assert_eq!(s.levels, [1, 0, 0]);
}

#[test]
fn empty_grain_basket_prompts_an_independent_order() {
    let mut s = State::new(0);
    for _ in 0..6 {
        apply(&mut s, json!({"type":"produce","source":"Kornkorb"}), 0);
    }
    // Consume every remaining grain without advancing time.
    for slot in &mut s.board {
        if slot.as_deref() == Some("Ähre") {
            *slot = None;
        }
    }
    deliver(&mut s, 1);
    s.offer(vec!["Brötchen".into()], false);
    deliver(&mut s, 3);
    assert_eq!(s.orders[0].items, ["Käsestulle"]);
    assert_eq!(s.orders.len(), 2);
    assert_eq!(s.orders[1].items, ["Erdbeerschale"]);
}

#[test]
fn campaign_carries_progress_and_pays_each_final_guest_once() {
    let mut s = start();
    s.coins = 380;
    apply(&mut s, json!({"type":"produce","source":"Kornkorb"}), 1);
    s.storage[3] = Some("Teig".into());
    apply(&mut s, json!({"type":"move","from":51,"to":31}), 2);
    apply(
        &mut s,
        json!({"type":"cook","device":"Ofen","recipe":"Brötchen"}),
        3,
    );
    let still_waiting = s.orders[0].id;
    let mut previous = 0;
    for (stage, price, items, source) in [
        (1, 8, vec!["Apfelstrudel"], "Kornkorb"),
        (2, 13, vec!["Beerenshake", "Beerenkuchen"], "Obstkiste"),
        (3, 13, vec!["Tomatencremesuppe", "Croûtons"], "Gemüsekorb"),
    ] {
        finish_room(&mut s);
        assert_eq!(s.sources[source].capacity, 8);
        assert_eq!(s.orders.len(), 3);
        assert_eq!(s.orders[0].id, still_waiting);
        let last = s.orders.iter().find(|o| o.finale).unwrap();
        assert_eq!(last.items, items);
        let id = last.id;
        assert!(id > previous);
        previous = id;
        let before = s.coins;
        deliver(&mut s, id);
        assert_eq!(s.stage, stage + 1);
        assert_eq!(s.coins, before + price);
        assert_eq!(s.orders.len(), 2);
        assert_eq!(
            act(&mut s, json!({"type":"serve","id":id}), 4),
            Err("order")
        );
    }
    assert_eq!(s.coins, 34);
    assert!(s.challenge.progress.is_empty());
    assert_eq!(s.sources["Kornkorb"].next_at, Some(6001));
    assert_eq!(s.sources["Kornkorb"].charges, 7);
    assert_eq!(s.devices["Ofen"].ready_at, Some(8003));
    let mut s: State = serde_json::from_slice(&serde_json::to_vec(&s).unwrap()).unwrap();
    apply(&mut s, json!({"type":"tick"}), 100000);
    assert!(s.devices["Ofen"].ready);
    assert_eq!(s.sources["Kornkorb"].charges, 8);
    assert!(s.served.contains(&"Croûtons".to_owned()));
}

#[test]
fn pending_mixer_waits_for_a_free_board_slot() {
    let mut s = start();
    s.coins = 90;
    finish_room(&mut s);
    for slot in &mut s.board {
        slot.get_or_insert("Ähre".into());
    }
    let id = s.orders[2].id;
    deliver(&mut s, id);
    assert_eq!(s.pending, ["Mixer"]);
    assert!(!s.devices.contains_key("Mixer"));
    let reserve = json!({"type":"reserve","item":"Apfelsaft"});
    assert_eq!(act(&mut s, reserve.clone(), 0), Err("locked"));
    let claim = json!({"type":"claim","item":"Mixer"});
    assert_eq!(act(&mut s, claim.clone(), 0), Err("full"));
    apply(&mut s, json!({"type":"move","from":0,"to":1}), 0);
    apply(&mut s, claim.clone(), 0);
    assert!(s.pending.is_empty());
    assert!(act(&mut s, claim, 0).is_err());
    assert_eq!(s.board[0].as_deref(), Some("Mixer"));
    apply(&mut s, reserve, 0);
    let old = s.orders[0].id;
    deliver(&mut s, old);
    assert_eq!(s.orders.last().unwrap().items, ["Apfelsaft"]);
    assert!(s.reserved.is_none());
}

#[test]
fn every_third_regular_order_can_include_two_dishes() {
    let mut s = start();
    assert_eq!(s.orders.len(), 2);
    let first = s.orders[1].id;
    deliver(&mut s, first);
    let pair = s.orders.last().unwrap();
    assert_eq!(pair.items, ["Brötchen", "Erdbeerschale"]);
    let id = pair.id;
    s.storage[0] = Some("Brötchen".into());
    assert_eq!(
        act(&mut s, json!({"type":"serve","id":id}), 0),
        Err("notReady")
    );
    assert_eq!(s.storage[0].as_deref(), Some("Brötchen"));
    s.storage[1] = Some("Erdbeerschale".into());
    let before = s.coins;
    apply(&mut s, json!({"type":"serve","id":id}), 0);
    assert_eq!(s.coins, before + 6);
    assert!(s.storage.iter().all(Option::is_none));
}

#[test]
fn endless_challenges_count_new_deliveries_only() {
    let mut s = start();
    s.coins = 380;
    for _ in 0..3 {
        finish_room(&mut s);
        let id = s.orders[2].id;
        deliver(&mut s, id);
    }
    assert_eq!(s.stage, 4);
    s.orders.clear();
    let feed = |s: &mut State, items: &[&str]| {
        s.offer(items.iter().map(|i| i.to_string()).collect(), false);
        deliver(s, s.orders[0].id);
        s.orders.clear();
    };
    feed(&mut s, &["Beerenshake", "Apfelstrudel"]);
    assert_eq!(s.challenge.progress, ["1"]);
    feed(&mut s, &["Beerenshake"]);
    feed(&mut s, &["Karottensaft"]);
    assert_eq!(s.challenge.kind, ChallengeKind::Specials);
    assert_eq!(s.challenge.medals, ["kitchens"]);
    for item in ["Käsetopf", "Beerenauflauf", "Marktsmoothie"] {
        feed(&mut s, &[item]);
    }
    assert_eq!(s.challenge.kind, ChallengeKind::Oven);
    for item in ["Brötchen", "Brötchen", "Käsestulle", "Croûtons"] {
        feed(&mut s, &[item]);
    }
    assert_eq!(s.challenge.kind, ChallengeKind::Devices);
    for item in ["Brötchen", "Beerenshake", "Käsetopf"] {
        feed(&mut s, &[item]);
    }
    assert_eq!(s.challenge.stars, 2);
    let before = s.coins;
    for enabled in [true, false, true] {
        apply(
            &mut s,
            json!({"type":"decorate","stage":2,"enabled":enabled}),
            0,
        );
        assert_eq!(s.coins, before - 30);
        assert!(s.owned[1]);
        assert_eq!(s.decorated[1], enabled);
    }
}

#[test]
fn tutorial_records_each_device_once() {
    let mut s = State::new(0);
    for _ in 0..2 {
        apply(&mut s, json!({"type":"tutorial","device":"Ofen"}), 0);
    }
    assert_eq!(s.tutorials, ["Ofen"]);
}

#[test]
fn shortest_wait_includes_work_already_in_the_oven() {
    let mut s = start();
    s.orders.clear();
    for basket in ["Kornkorb", "Obstkiste"] {
        let source = s.sources.get_mut(basket).unwrap();
        source.charges = 0;
        source.next_at = Some(6000);
    }
    let oven = s.devices.get_mut("Ofen").unwrap();
    oven.recipe = Some("Brötchen".into());
    oven.ready_at = Some(1000);
    s.fill_orders().unwrap();
    // The roll is a second away. New berries take twelve seconds.
    assert_eq!(s.orders[0].items, ["Brötchen"]);
    // The same output must not also be promised to a cheese toast.
    assert_eq!(s.orders[1].items, ["Erdbeerschale"]);
}

#[test]
fn older_recipes_return_after_all_new_dishes_have_been_seen() {
    let mut s = start();
    s.stage = 2;
    s.install("Mixer", 33);
    s.orders.clear();
    s.last_offered.clear();
    for r in CATALOG.dishes.iter().filter(|r| r.stage == 2) {
        s.last_offered.insert(r.item.clone(), 2);
    }
    s.fill_orders().unwrap();
    assert_eq!(s.orders[0].items, ["Brötchen"]);
}

// SPDX-License-Identifier: AGPL-3.0-or-later

#[cfg(any(test, target_arch = "wasm32"))]
mod bridge;
mod catalog;
mod kitchen;
mod orders;
mod progress;
#[cfg(test)]
mod tests;

use catalog::CATALOG;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
type Rule<T = ()> = Result<T, &'static str>;
type Slot = Option<String>;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    schema: u8,
    now: u64,
    board: Vec<Slot>,
    storage: Vec<Slot>,
    sources: BTreeMap<String, Source>,
    devices: BTreeMap<String, Device>,
    pending: Vec<String>,
    orders: Vec<Order>,
    coins: u32,
    stage: u8,
    levels: [u8; 3],
    delivered: u32,
    served: Vec<String>,
    reserved: Slot,
    undo: Option<Discard>,
    tutorials: Vec<String>,
    challenge: Challenge,
    owned: [bool; 3],
    decorated: [bool; 3],
    last_offered: BTreeMap<String, u32>,
    next_id: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Source {
    item: String,
    charges: u8,
    capacity: u8,
    next_at: Option<u64>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Device {
    inputs: Vec<String>,
    recipe: Slot,
    ready_at: Option<u64>,
    ready: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Order {
    id: u32,
    items: Vec<String>,
    reward: u32,
    #[serde(rename = "final")]
    finale: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct Discard {
    slot: usize,
    item: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
struct Challenge {
    kind: ChallengeKind,
    progress: Vec<String>,
    medals: Vec<String>,
    stars: u32,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
enum ChallengeKind {
    #[default]
    Kitchens,
    Specials,
    Oven,
    Devices,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Action {
    Tick,
    Move {
        from: usize,
        to: usize,
    },
    Produce {
        source: String,
    },
    Configure {
        source: String,
        item: String,
    },
    Cook {
        device: String,
        recipe: String,
    },
    Unload {
        device: String,
        index: usize,
        to: Option<usize>,
    },
    Collect {
        device: String,
        to: Option<usize>,
    },
    Serve {
        id: u32,
    },
    Upgrade {
        stage: u8,
        level: u8,
    },
    Claim {
        item: String,
        to: Option<usize>,
    },
    Discard {
        slot: usize,
    },
    Undo,
    Reserve {
        item: Slot,
    },
    Tutorial {
        device: String,
    },
    Decorate {
        stage: u8,
        enabled: bool,
    },
}

impl State {
    pub fn new(now: u64) -> Self {
        let mut game = Self {
            schema: 1,
            now,
            board: vec![None; 48],
            storage: vec![None; 12],
            sources: BTreeMap::new(),
            devices: BTreeMap::new(),
            pending: vec![],
            orders: vec![],
            coins: 0,
            stage: 1,
            levels: [0; 3],
            delivered: 0,
            served: vec![],
            reserved: None,
            undo: None,
            tutorials: vec![],
            challenge: Challenge::default(),
            owned: [false; 3],
            decorated: [false; 3],
            last_offered: BTreeMap::new(),
            next_id: 1,
        };
        for (item, slot) in [
            ("Kornkorb", 7),
            ("Obstkiste", 9),
            ("Milchkanne", 11),
            ("Ofen", 31),
        ] {
            game.install(item, slot);
        }
        game.offer(vec!["Brötchen".into()], false);
        game
    }

    /// The caller commits the returned snapshot atomically. Failure discards all changes.
    pub fn apply(&self, action: Action, now: u64) -> Rule<Self> {
        let mut next = self.clone();
        next.advance(now);
        if !matches!(
            action,
            Action::Tick | Action::Undo | Action::Tutorial { .. }
        ) {
            next.undo = None;
        }
        match action {
            Action::Tick => {}
            Action::Move { from, to } => next.move_item(from, to)?,
            Action::Produce { source } => next.produce(&source)?,
            Action::Configure { source, item } => next.configure(&source, item)?,
            Action::Cook { device, recipe } => next.cook(&device, &recipe)?,
            Action::Unload { device, index, to } => next.unload(&device, index, to)?,
            Action::Collect { device, to } => next.collect(&device, to)?,
            Action::Discard { slot } => next.discard(slot)?,
            Action::Undo => next.restore()?,
            Action::Serve { id } => next.serve(id)?,
            Action::Upgrade { stage, level } => next.upgrade(stage, level)?,
            Action::Claim { item, to } => next.claim(&item, to)?,
            Action::Reserve { item } => next.reserve(item)?,
            Action::Tutorial { device } => next.tutorial(device)?,
            Action::Decorate { stage, enabled } => next.decorate(stage, enabled)?,
        }
        Ok(next)
    }

    fn offer(&mut self, items: Vec<String>, finale: bool) {
        let reward = items
            .iter()
            .filter_map(|s| CATALOG.recipe(s))
            .map(|r| r.reward)
            .sum();
        let id = self.next_id;
        self.next_id += 1;
        for item in &items {
            self.last_offered.insert(item.clone(), id);
        }
        self.orders.push(Order {
            id,
            items,
            reward,
            finale,
        });
    }

    fn serve(&mut self, id: u32) -> Rule {
        let index = self.orders.iter().position(|o| o.id == id).ok_or("order")?;
        let order = self.orders.remove(index);
        for item in &order.items {
            self.consume(item)?;
            if !self.served.contains(item) {
                self.served.push(item.clone());
            }
        }
        self.coins = self.coins.checked_add(order.reward).ok_or("invalid")?;
        self.delivered = self.delivered.checked_add(1).ok_or("invalid")?;
        if self.stage == 4 {
            self.challenge.record(&order.items);
        }
        if order.finale {
            self.open_next()?;
        } else if self.delivered == 1 {
            self.offer(vec!["Käsestulle".into()], false);
        } else {
            self.fill_orders()?;
        }
        Ok(())
    }
}

impl State {
    pub fn valid(&self) -> bool {
        self.schema == 1
            && self.board.len() == 48
            && self.storage.len() == 12
            && (1..=4).contains(&self.stage)
            && self.levels.iter().all(|l| *l <= 5)
            && self
                .sources
                .values()
                .all(|s| s.charges <= s.capacity && s.capacity <= 8)
    }
}

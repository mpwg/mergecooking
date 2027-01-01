// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{CATALOG, Rule, Slot, State, kitchen::INTERVAL};
use std::collections::{BTreeMap, BTreeSet};

pub(super) const MENUS: [[&str; 2]; 3] = [
    ["Brötchen", "Erdbeerschale"],
    ["Beerenshake", "Apfelstrudel"],
    ["Karottensuppe", "Croûtons"],
];

/// A virtual shopping list. The real ingredients remain freely usable.
#[derive(Clone, Default)]
struct Supply {
    inventory: Vec<String>,
    demand: BTreeMap<String, u64>,
    cooking: BTreeMap<String, u64>,
}

#[derive(Default)]
struct Delay {
    wait: u64,
    busy: bool,
    devices: BTreeSet<String>,
}

impl Supply {
    fn new(game: &State) -> Self {
        let mut cooking = BTreeMap::new();
        let mut inventory: Vec<_> = game
            .board
            .iter()
            .chain(&game.storage)
            .flatten()
            .cloned()
            .collect();
        for d in game.devices.values() {
            inventory.extend(d.inputs.iter().cloned());
            if d.ready {
                inventory.extend(d.recipe.iter().cloned());
            } else if let (Some(recipe), Some(deadline)) = (&d.recipe, d.ready_at) {
                cooking.insert(recipe.clone(), deadline);
            }
        }
        Self {
            inventory,
            cooking,
            ..Self::default()
        }
    }

    fn require(&mut self, game: &State, item: &str, delay: &mut Delay) -> Rule {
        if let Some(i) = self.inventory.iter().position(|s| s == item) {
            self.inventory.swap_remove(i);
            return Ok(());
        }
        // The ingredients in a running recipe have already been spent.
        // Reserve that single future output, not another batch of ingredients.
        if let Some(deadline) = self.cooking.remove(item) {
            delay.wait = delay.wait.max(deadline.saturating_sub(game.now));
            return Ok(());
        }
        if let Some((name, _)) = CATALOG.source_for(item) {
            let s = game.sources.get(name).ok_or("locked")?;
            let units = self.demand.entry(name.to_owned()).or_default();
            *units += 1;
            let missing = units.saturating_sub(u64::from(s.charges));
            if missing > 0 {
                let next = s.next_at.unwrap_or(game.now + INTERVAL);
                delay.wait = delay
                    .wait
                    .max(next.saturating_sub(game.now) + (missing - 1) * INTERVAL);
            }
            return Ok(());
        }
        let r = CATALOG.recipe(item).ok_or("invalid")?;
        if r.device != "Brett" {
            let d = game.devices.get(&r.device).ok_or("locked")?;
            delay.devices.insert(r.device.clone());
            if d.recipe.is_some() || !d.inputs.iter().all(|i| r.inputs.contains(i)) {
                delay.busy = true;
                delay.wait = delay
                    .wait
                    .max(d.ready_at.unwrap_or(game.now).saturating_sub(game.now));
            }
        }
        for needed in &r.inputs {
            self.require(game, needed, delay)?;
        }
        Ok(())
    }
}

impl State {
    pub(super) fn producible(&self, item: &str) -> bool {
        if let Some((source, _)) = CATALOG.source_for(item) {
            return self.sources.contains_key(source);
        }
        CATALOG.recipe(item).is_some_and(|r| {
            r.stage <= self.stage
                && (r.device == "Brett" || self.devices.contains_key(&r.device))
                && r.inputs.iter().all(|s| self.producible(s))
        })
    }

    pub(super) fn reserve(&mut self, item: Slot) -> Rule {
        if self.stage < 2
            || item.as_ref().is_some_and(|name| {
                !self.producible(name) || CATALOG.recipe(name).is_none_or(|r| r.reward == 0)
            })
        {
            return Err("locked");
        }
        self.reserved = item;
        Ok(())
    }

    pub(super) fn fill_orders(&mut self) -> Rule {
        while self.orders.iter().filter(|o| !o.finale).count() < 2 {
            let items = if let Some(item) = self.reserved.take() {
                vec![item]
            } else {
                self.pick_order()?
            };
            self.offer(items, false);
        }
        self.orders.sort_by_key(|o| o.finale);
        Ok(())
    }

    fn pick_order(&self) -> Rule<Vec<String>> {
        let mut remaining = Supply::new(self);
        let mut existing = Delay::default();
        for order in &self.orders {
            for item in &order.items {
                if self.producible(item) {
                    remaining.require(self, item, &mut existing)?;
                }
            }
        }
        let waiting = self.orders.iter().find(|o| !o.finale);
        let finals = u32::from(self.stage - 1) + u32::from(self.orders.iter().any(|o| o.finale));
        let regular = self.next_id.saturating_sub(2 + finals);
        let pairs = regular.is_multiple_of(3) && waiting.is_some_and(|o| o.items.len() == 1);
        let singles = CATALOG.dishes.iter().map(|r| vec![r.item.clone()]);
        let menus = MENUS
            .iter()
            .filter(|_| pairs)
            .map(|p| p.iter().map(|s| s.to_string()).collect());

        let mut best = None;
        for items in singles.chain(menus) {
            if !items.iter().all(|s| self.producible(s)) {
                continue;
            }
            let mut supply = remaining.clone();
            let mut delay = Delay::default();
            for item in &items {
                supply.require(self, item, &mut delay)?;
            }
            let blocked = delay.wait > 0 || delay.busy;
            if items.len() == 2 && blocked {
                continue;
            }
            let overlap = existing.wait > 0 && !delay.devices.is_disjoint(&existing.devices);
            let duplicate = self
                .orders
                .iter()
                .any(|o| o.items.iter().any(|s| items.contains(s)));
            let priority = items
                .iter()
                .filter_map(|s| CATALOG.recipe(s))
                .map(|r| {
                    if self.stage == 4 {
                        CATALOG
                            .dishes
                            .iter()
                            .filter(|d| d.stage == r.stage)
                            .filter_map(|d| self.last_offered.get(&d.item))
                            .max()
                            .copied()
                            .unwrap_or(0)
                    } else {
                        u32::from(r.stage != self.stage || self.last_offered.contains_key(&r.item))
                    }
                })
                .min()
                .unwrap_or(0);
            let last = items
                .iter()
                .filter_map(|s| self.last_offered.get(s))
                .max()
                .copied()
                .unwrap_or(0);
            let rank = (
                blocked,
                delay.wait,
                overlap,
                items.len() == 1,
                duplicate,
                priority,
                last,
            );
            if best.as_ref().is_none_or(|(prev, _)| rank < *prev) {
                best = Some((rank, items));
            }
        }
        best.map(|(_, items)| items).ok_or("locked")
    }
}

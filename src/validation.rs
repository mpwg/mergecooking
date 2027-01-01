// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{CATALOG, ChallengeKind, MAX_TIME, State, kitchen::INTERVAL, orders::MENUS};

fn unique(items: &[String]) -> bool {
    items
        .iter()
        .enumerate()
        .all(|(i, x)| !items[..i].contains(x))
}

impl State {
    /// Reject inconsistent saves before using their clocks, identifiers or prices.
    pub fn valid(&self) -> bool {
        self.schema == 1
            && self.now <= MAX_TIME
            && (1..=4).contains(&self.stage)
            && self.board.len() == 48
            && self.storage.len() == 12
            && self.valid_progress()
            && self.valid_equipment()
            && self.valid_contents()
            && self.valid_orders()
    }

    fn valid_progress(&self) -> bool {
        for (i, &level) in self.levels.iter().enumerate() {
            let room = i as u8 + 1;
            if level > 5
                || (room < self.stage && level != 5)
                || (room > self.stage && level != 0)
                || (self.decorated[i] && !self.owned[i])
                || (self.owned[i] && self.stage != 4)
            {
                return false;
            }
        }
        let c = &self.challenge;
        if c.progress.len() > 2 || !unique(&c.progress) || !unique(&c.medals) {
            return false;
        }
        if self.stage < 4 {
            return c.kind == ChallengeKind::Kitchens
                && c.progress.is_empty()
                && c.medals.is_empty()
                && c.stars == 0;
        }
        let (kind, medal_count) = match (c.stars, c.medals.len()) {
            (0, 0) => (ChallengeKind::Kitchens, 0),
            (0, 1) => (ChallengeKind::Specials, 1),
            (0, _) => (ChallengeKind::Oven, 2),
            (1, _) => (ChallengeKind::Devices, 3),
            (n, _) if n.is_multiple_of(2) => (ChallengeKind::Oven, 4),
            _ => (ChallengeKind::Devices, 4),
        };
        c.kind == kind
            && c.medals == ["kitchens", "specials", "oven", "devices"][..medal_count]
            && c.progress.iter().all(|item| match c.kind {
                ChallengeKind::Kitchens => matches!(item.as_str(), "1" | "2" | "3"),
                ChallengeKind::Specials => CATALOG.recipe(item).is_some_and(|r| r.stage == 4),
                ChallengeKind::Oven => CATALOG
                    .recipe(item)
                    .is_some_and(|r| r.device == "Ofen" && r.reward > 0),
                ChallengeKind::Devices => self.devices.contains_key(item),
            })
    }

    fn valid_equipment(&self) -> bool {
        let placed = |item: &str| {
            self.board
                .iter()
                .filter(|v| v.as_deref() == Some(item))
                .count()
        };
        let mut expected = 0;
        for (name, stage, options) in &CATALOG.sources {
            if *stage > self.stage {
                continue;
            }
            expected += 1;
            if self.pending.contains(name) && *stage == self.stage && self.stage > 1 {
                continue;
            }
            let Some(source) = self.sources.get(name) else {
                return false;
            };
            if placed(name) != 1
                || !options.contains(&source.item)
                || source.capacity != self.source_capacity(name)
                || source.charges > source.capacity
            {
                return false;
            }
            match source.next_at {
                Some(t)
                    if source.charges < source.capacity
                        && t > self.now
                        && t <= self.now + INTERVAL => {}
                None if source.charges == source.capacity => {}
                _ => return false,
            }
        }
        for (name, stage) in &CATALOG.devices {
            if name == "Brett" || *stage > self.stage {
                continue;
            }
            expected += 1;
            if self.pending.contains(name) && *stage == self.stage && self.stage > 1 {
                continue;
            }
            let Some(d) = self.devices.get(name) else {
                return false;
            };
            if placed(name) != 1 {
                return false;
            }
            match (&d.recipe, d.ready_at) {
                (None, None)
                    if !d.ready
                        && unique(&d.inputs)
                        && CATALOG.recipes().any(|r| {
                            r.device == *name
                                && r.stage <= self.stage
                                && d.inputs.iter().all(|i| r.inputs.contains(i))
                        }) => {}
                (Some(item), Some(t))
                    if d.inputs.is_empty()
                        && d.ready == (t <= self.now)
                        && CATALOG.recipe(item).is_some_and(|r| {
                            r.device == *name
                                && r.stage <= self.stage
                                && t <= self.now + r.seconds * 1000
                        }) => {}
                _ => return false,
            }
        }
        self.devices.len() + self.sources.len() + self.pending.len() == expected
            && unique(&self.tutorials)
            && self.tutorials.iter().all(|d| self.devices.contains_key(d))
    }

    fn valid_contents(&self) -> bool {
        self.board.iter().flatten().all(|i| {
            self.sources.contains_key(i) || self.devices.contains_key(i) || self.producible(i)
        }) && self.storage.iter().flatten().all(|i| self.producible(i))
            && self.undo.as_ref().is_none_or(|undo| {
                self.producible(&undo.item)
                    && self
                        .board
                        .iter()
                        .chain(&self.storage)
                        .nth(undo.slot)
                        .is_some_and(Option::is_none)
            })
    }

    fn valid_orders(&self) -> bool {
        let active = |i: &str| {
            CATALOG
                .recipe(i)
                .is_some_and(|r| r.reward > 0 && r.stage <= self.stage)
        };
        let final_due = self.stage < 4 && self.levels[(self.stage - 1) as usize] == 5;
        let regular = if self.delivered < 2 { 1 } else { 2 };
        if self.orders.len() != regular + usize::from(final_due)
            || self.next_id > u32::MAX - 3
            || self.delivered.checked_add(self.orders.len() as u32 + 1) != Some(self.next_id)
            || self
                .reserved
                .as_ref()
                .is_some_and(|i| self.stage < 2 || !active(i) || !self.producible(i))
            || !unique(&self.served)
            || !self.served.iter().all(|s| active(s))
            || !self
                .last_offered
                .iter()
                .all(|(name, id)| active(name) && *id > 0 && *id < self.next_id)
        {
            return false;
        }
        for (index, o) in self.orders.iter().enumerate() {
            if o.id == 0
                || o.id >= self.next_id
                || self.orders[..index].iter().any(|prev| prev.id == o.id)
                || o.finale != (index == regular)
            {
                return false;
            }
            let wanted = if o.finale {
                o.items == CATALOG.finals[(self.stage - 1) as usize]
            } else if self.delivered == 0 {
                o.items == ["Brötchen"]
            } else if self.delivered == 1 {
                o.items == ["Käsestulle"]
            } else {
                (o.items.len() == 1 || MENUS.iter().any(|pair| o.items == *pair))
                    && o.items.iter().all(|i| self.producible(i))
            };
            if !wanted
                || !o.items.iter().all(|s| active(s))
                || o.reward
                    != o.items
                        .iter()
                        .filter_map(|s| CATALOG.recipe(s))
                        .map(|r| r.reward)
                        .sum::<u32>()
            {
                return false;
            }
        }
        true
    }
}

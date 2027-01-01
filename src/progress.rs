// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{CATALOG, Challenge, ChallengeKind, Rule, State};

impl State {
    pub(super) fn tutorial(&mut self, device: String) -> Rule {
        if !self.devices.contains_key(&device) {
            return Err("locked");
        }
        if !self.tutorials.contains(&device) {
            self.tutorials.push(device);
        }
        Ok(())
    }

    pub(super) fn upgrade(&mut self, stage: u8, level: u8) -> Rule {
        if self.stage != stage || !(1..=3).contains(&stage) {
            return Err("locked");
        }
        let room = usize::from(stage - 1);
        if level > 5 || level != self.levels[room] + 1 {
            return Err("locked");
        }
        let cost = CATALOG.costs[room][usize::from(level - 1)];
        self.coins = self.coins.checked_sub(cost).ok_or("funds")?;
        self.levels[room] = level;
        if level == 3 {
            let item = ["Kornkorb", "Obstkiste", "Gemüsekorb"][room];
            if let Some(s) = self.sources.get_mut(item) {
                s.capacity = 8;
                s.charges += 2;
            }
        }
        if level == 5 {
            self.offer(CATALOG.finals[room].clone(), true);
        }
        Ok(())
    }

    pub(super) fn open_next(&mut self) -> Rule {
        // Equipment carried over from a previous restaurant must be placed too.
        if self.stage >= 4
            || self.levels[usize::from(self.stage - 1)] != 5
            || !self.pending.is_empty()
        {
            return Err("locked");
        }
        self.stage += 1;
        let extras: &[(&str, usize)] = match self.stage {
            2 => &[("Mixer", 33)],
            3 => &[("Gemüsekorb", 19), ("Topf", 35)],
            _ => &[],
        };
        for &(item, preferred) in extras {
            if self.board[preferred].is_none() {
                self.install(item, preferred);
            } else if let Some(i) = self.board.iter().position(Option::is_none) {
                self.install(item, i);
            } else {
                self.pending.push(item.to_owned());
            }
        }
        Ok(())
    }

    pub(super) fn claim(&mut self, item: &str, to: Option<usize>) -> Rule {
        let index = self
            .pending
            .iter()
            .position(|name| name == item)
            .ok_or("locked")?;
        let i = to
            .or_else(|| self.board.iter().position(Option::is_none))
            .ok_or("full")?;
        if self.board.get(i).is_none_or(Option::is_some) {
            return Err("occupied");
        }
        self.pending.remove(index);
        self.install(item, i);
        Ok(())
    }

    pub(super) fn decorate(&mut self, stage: u8, enabled: bool) -> Rule {
        if self.stage != 4 || !(1..=3).contains(&stage) {
            return Err("locked");
        }
        let i = usize::from(stage - 1);
        if enabled && !self.owned[i] {
            self.coins = self.coins.checked_sub(30).ok_or("funds")?;
            self.owned[i] = true;
        }
        self.decorated[i] = enabled;
        Ok(())
    }
}

impl Challenge {
    pub(super) fn record(&mut self, items: &[String]) {
        use ChallengeKind::*;
        let recipes = items.iter().filter_map(|s| CATALOG.recipe(s));
        if self.kind == Kitchens {
            // A mixed menu can only help one restaurant, in campaign order.
            let room = recipes
                .map(|r| r.stage)
                .filter(|s| *s < 4 && !self.progress.contains(&s.to_string()))
                .min();
            if let Some(n) = room {
                self.progress.push(n.to_string());
            }
        } else {
            for recipe in recipes {
                let token = match self.kind {
                    Specials if recipe.stage == 4 => &recipe.item,
                    Oven if recipe.device == "Ofen" => &recipe.item,
                    Devices if recipe.device != "Brett" => &recipe.device,
                    _ => continue,
                };
                if !self.progress.contains(token) {
                    self.progress.push(token.clone());
                }
            }
        }
        if self.progress.len() < 3 {
            return;
        }
        let (medal, next) = match self.kind {
            Kitchens => ("kitchens", Specials),
            Specials => ("specials", Oven),
            Oven => ("oven", Devices),
            Devices => ("devices", Oven),
        };
        if !self.medals.iter().any(|m| m == medal) {
            self.medals.push(medal.to_owned());
        }
        if matches!(self.kind, Oven | Devices) {
            self.stars = self.stars.saturating_add(1);
        }
        self.kind = next;
        self.progress.clear();
    }
}

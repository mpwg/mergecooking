// SPDX-License-Identifier: AGPL-3.0-or-later

use super::{CATALOG, Device, Discard, Rule, Slot, Source, State};

pub(super) const INTERVAL: u64 = 6000;

impl State {
    pub(super) fn source_capacity(&self, item: &str) -> u8 {
        let owner = match item {
            "Kornkorb" => Some(0),
            "Obstkiste" => Some(1),
            "Gemüsekorb" => Some(2),
            _ => None,
        };
        if owner.is_some_and(|i| self.levels[i] >= 3) {
            8
        } else {
            6
        }
    }
    pub(super) fn install(&mut self, item: &str, slot: usize) {
        if let Some((_, _, options)) = CATALOG.sources.iter().find(|(name, _, _)| name == item) {
            let capacity = self.source_capacity(item);
            self.sources.insert(
                item.to_owned(),
                Source {
                    item: options[0].clone(),
                    charges: capacity,
                    capacity,
                    next_at: None,
                },
            );
        } else {
            self.devices.insert(item.to_owned(), Device::default());
        }
        self.board[slot] = Some(item.to_owned());
    }

    pub(super) fn advance(&mut self, now: u64) {
        self.now = self.now.max(now);
        for source in self.sources.values_mut() {
            if let Some(next) = source.next_at
                && self.now >= next
            {
                let elapsed = (self.now - next) / INTERVAL + 1;
                let missing = u64::from(source.capacity - source.charges);
                source.charges += elapsed.min(missing) as u8;
                source.next_at = (elapsed < missing).then(|| next + elapsed * INTERVAL);
            }
        }
        for d in self.devices.values_mut() {
            d.ready = d.ready_at.is_some_and(|at| self.now >= at);
        }
    }

    fn location(&self, item: &str) -> Rule<usize> {
        self.board
            .iter()
            .position(|v| v.as_deref() == Some(item))
            .ok_or("locked")
    }

    fn slot(&mut self, idx: usize) -> Rule<&mut Slot> {
        match idx {
            0..48 => self.board.get_mut(idx),
            48..60 => self.storage.get_mut(idx - 48),
            _ => None,
        }
        .ok_or("invalid")
    }

    fn destination(&self, origin: usize, to: Option<usize>) -> Rule<usize> {
        if let Some(i) = to {
            return Ok(i);
        }
        self.board
            .iter()
            .enumerate()
            .filter(|(_, slot)| slot.is_none())
            .map(|(i, _)| i)
            .min_by_key(|i| (i % 6).abs_diff(origin % 6) + (i / 6).abs_diff(origin / 6))
            .ok_or("full")
    }

    pub(super) fn produce(&mut self, source: &str) -> Rule {
        let slot = self.destination(self.location(source)?, None)?;
        let s = self.sources.get_mut(source).ok_or("locked")?;
        if s.charges == 0 {
            return Err("empty");
        }
        s.charges -= 1;
        s.next_at.get_or_insert(self.now + INTERVAL);
        self.board[slot] = Some(s.item.clone());
        Ok(())
    }

    pub(super) fn configure(&mut self, source: &str, item: String) -> Rule {
        let s = self.sources.get_mut(source).ok_or("locked")?;
        if !CATALOG
            .sources
            .iter()
            .any(|(name, _, items)| name == source && items.contains(&item))
        {
            return Err("incompatible");
        }
        s.item = item;
        Ok(())
    }

    fn take_food(&mut self, idx: usize) -> Rule<String> {
        let item = self.slot(idx)?.take().ok_or("empty")?;
        if self.sources.contains_key(&item) || self.devices.contains_key(&item) {
            return Err("locked");
        }
        Ok(item)
    }

    pub(super) fn discard(&mut self, slot: usize) -> Rule {
        self.undo = Some(Discard {
            slot,
            item: self.take_food(slot)?,
        });
        Ok(())
    }
    pub(super) fn restore(&mut self) -> Rule {
        let removed = self.undo.take().ok_or("invalid")?;
        let slot = self.slot(removed.slot)?;
        if slot.is_some() {
            return Err("occupied");
        }
        *slot = Some(removed.item);
        Ok(())
    }

    pub(super) fn move_item(&mut self, from: usize, to: usize) -> Rule {
        if from == to {
            return Err("invalid");
        }
        let item = self.take_food(from)?;
        self.place(item, to)
    }

    fn place(&mut self, item: String, to: usize) -> Rule {
        if let Some(target) = self.slot(to)?.clone() {
            if self.devices.contains_key(&target) {
                return self.load(&target, item);
            }
            if item != target {
                return Err("incompatible");
            }
            let merged = CATALOG
                .recipes()
                .find(|r| r.stage <= self.stage && r.device == "Brett" && r.inputs[0] == item)
                .ok_or("incompatible")?;
            *self.slot(to)? = Some(merged.item.clone());
        } else {
            *self.slot(to)? = Some(item);
        }
        Ok(())
    }

    fn load(&mut self, device: &str, item: String) -> Rule {
        let d = self.devices.get_mut(device).ok_or("locked")?;
        if d.recipe.is_some() {
            return Err("busy");
        }
        if d.inputs.contains(&item) {
            return Err("incompatible");
        }
        d.inputs.push(item);
        if !CATALOG.recipes().any(|r| {
            r.stage <= self.stage
                && r.device == device
                && d.inputs.iter().all(|i| r.inputs.contains(i))
        }) {
            return Err("incompatible");
        }
        Ok(())
    }

    pub(super) fn cook(&mut self, device: &str, item: &str) -> Rule {
        let d = self.devices.get_mut(device).ok_or("locked")?;
        if d.recipe.is_some() {
            return Err("busy");
        }
        let r = CATALOG.recipe(item).ok_or("invalid")?;
        if r.stage > self.stage
            || r.device != device
            || r.inputs.len() != d.inputs.len()
            || !r.inputs.iter().all(|s| d.inputs.contains(s))
        {
            return Err("incompatible");
        }
        d.inputs.clear();
        d.recipe = Some(item.to_owned());
        d.ready_at = Some(self.now + r.seconds * 1000);
        Ok(())
    }

    pub(super) fn unload(&mut self, device: &str, index: usize, to: Option<usize>) -> Rule {
        let target = self.destination(self.location(device)?, to)?;
        let d = self.devices.get_mut(device).ok_or("locked")?;
        if index >= d.inputs.len() {
            return Err("invalid");
        }
        let item = d.inputs.remove(index);
        if self.slot(target)?.is_some() {
            let other = self.take_food(target)?;
            self.load(device, other)?;
        }
        *self.slot(target)? = Some(item);
        Ok(())
    }

    pub(super) fn collect(&mut self, device: &str, to: Option<usize>) -> Rule {
        let target = self.destination(self.location(device)?, to)?;
        let d = self.devices.get_mut(device).ok_or("locked")?;
        if !d.ready {
            return Err("notReady");
        }
        let item = d.recipe.take().ok_or("notReady")?;
        *d = Device::default();
        self.place(item, target)
    }

    pub(super) fn consume(&mut self, item: &str) -> Rule {
        if let Some(d) = self
            .devices
            .values_mut()
            .find(|d| d.ready && d.recipe.as_deref() == Some(item))
        {
            *d = Device::default();
            return Ok(());
        }
        let slot = self
            .board
            .iter_mut()
            .chain(&mut self.storage)
            .find(|s| s.as_deref() == Some(item))
            .ok_or("notReady")?;
        *slot = None;
        Ok(())
    }
}

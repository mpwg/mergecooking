// SPDX-License-Identifier: AGPL-3.0-or-later

use serde::Deserialize;
use std::{collections::BTreeMap, sync::LazyLock};

pub static CATALOG: LazyLock<Catalog> = LazyLock::new(|| {
    let catalog: Catalog = serde_json::from_str(include_str!("../web/catalog.json"))
        .expect("invalid recipe catalogue");
    catalog.validate().expect("unreachable recipe");
    catalog
});

#[derive(Debug, Deserialize)]
#[serde(from = "(u8, String, String, Vec<String>, u64, u32)")]
pub struct Recipe {
    pub stage: u8,
    pub item: String,
    pub device: String,
    pub inputs: Vec<String>,
    pub seconds: u64,
    pub reward: u32,
}
impl From<(u8, String, String, Vec<String>, u64, u32)> for Recipe {
    fn from(
        (stage, item, device, inputs, seconds, reward): (u8, String, String, Vec<String>, u64, u32),
    ) -> Self {
        Self {
            stage,
            item,
            device,
            inputs,
            seconds,
            reward,
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct Catalog {
    pub sources: Vec<(String, u8, Vec<String>)>,
    pub devices: BTreeMap<String, u8>,
    pub prep: Vec<Recipe>,
    pub dishes: Vec<Recipe>,
    pub finals: [Vec<String>; 3],
    pub costs: [[u32; 5]; 3],
}

impl Catalog {
    pub fn recipes(&self) -> impl Iterator<Item = &Recipe> {
        self.prep.iter().chain(&self.dishes)
    }

    pub fn recipe(&self, item: &str) -> Option<&Recipe> {
        self.recipes().find(|r| r.item == item)
    }
}

impl Catalog {
    pub fn source_for(&self, item: &str) -> Option<(&str, u8)> {
        self.sources
            .iter()
            .find(|(_, _, items)| items.iter().any(|name| name == item))
            .map(|(name, stage, _)| (name.as_str(), *stage))
    }

    fn trace<'a>(&'a self, item: &'a str, stage: u8, stack: &mut Vec<&'a str>) -> super::Rule {
        if let Some((_, first)) = self.source_for(item) {
            return if first <= stage {
                Ok(())
            } else {
                Err("locked")
            };
        }
        let recipe = self.recipe(item).ok_or("unknown")?;
        if recipe.stage > stage {
            return Err("locked");
        }
        if stack.contains(&item) {
            return Err("cycle");
        }
        stack.push(item);
        for input in &recipe.inputs {
            self.trace(input, recipe.stage, stack)?;
        }
        stack.pop();
        Ok(())
    }

    pub fn validate(&self) -> super::Rule {
        use std::collections::BTreeSet;
        let mut ids: BTreeSet<&str> = self.devices.keys().map(String::as_str).collect();
        for (name, stage, items) in &self.sources {
            if !(1..=3).contains(stage)
                || items.is_empty()
                || !ids.insert(name)
                || items.iter().any(|i| !ids.insert(i))
            {
                return Err("duplicate");
            }
        }
        let mut merges = BTreeSet::new();
        for r in self.recipes() {
            if !ids.insert(&r.item) {
                return Err("duplicate");
            }
            if !(1..=4).contains(&r.stage)
                || self.devices.get(&r.device).is_none_or(|d| *d > r.stage)
            {
                return Err("device");
            }
            if r.device == "Brett" {
                if r.inputs.len() != 2
                    || r.inputs[0] != r.inputs[1]
                    || !merges.insert(&r.inputs[0])
                    || r.seconds != 0
                {
                    return Err("merge");
                }
            } else if !(1..=3).contains(&r.inputs.len())
                || r.seconds == 0
                || r.inputs.iter().collect::<BTreeSet<_>>().len() != r.inputs.len()
            {
                return Err("inputs");
            }
        }
        for r in self.recipes() {
            self.trace(&r.item, r.stage, &mut Vec::new())?;
        }
        if self.costs.iter().flatten().any(|v| *v == 0)
            || self.dishes.iter().any(|r| r.reward == 0)
            || self.prep.iter().any(|r| r.reward != 0)
        {
            return Err("prices");
        }
        for (i, items) in self.finals.iter().enumerate() {
            if items.is_empty()
                || items.iter().any(|s| {
                    self.recipe(s)
                        .is_none_or(|r| r.reward == 0 || r.stage as usize > i + 1)
                })
            {
                return Err("final");
            }
        }
        Ok(())
    }
}

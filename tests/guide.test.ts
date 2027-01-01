// SPDX-License-Identifier: AGPL-3.0-or-later
import { asset } from "./asset";

import { expect, test } from "bun:test";
import {
  loadEngine,
  type Action,
  type Engine,
  type State,
} from "../web/engine";
import { nextStep, satisfied } from "../web/guide";
import catalog from "../web/catalog.json";

function kitchen(): State {
  const board: State["board"] = Array(48).fill(null);
  board[7] = "Kornkorb";
  board[9] = "Obstkiste";
  board[11] = "Milchkanne";
  board[31] = "Ofen";
  return {
    board,
    schema: 1,
    now: 0,
    storage: Array(12).fill(null),
    sources: {
      Kornkorb: { item: "Ähre", charges: 6, capacity: 6, nextAt: null },
      Obstkiste: { item: "Apfel", charges: 6, capacity: 6, nextAt: null },
      Milchkanne: { item: "Milch", charges: 6, capacity: 6, nextAt: null },
    },
    devices: {
      Ofen: { recipe: null, ready: false, readyAt: null, inputs: [] },
    },
    pending: [],
    orders: [],
    coins: 0,
    stage: 1,
    levels: [0, 0, 0],
    delivered: 0,
    served: [],
    reserved: null,
    undo: null,
    tutorials: [],
    challenge: { kind: "kitchens", progress: [], medals: [], stars: 0 },
    owned: [false, false, false],
    decorated: [false, false, false],
  };
}

test("only count a ready serving once, including storage and finished appliances", () => {
  const game = kitchen();
  game.storage[4] = "Erdbeerschale";
  game.devices.Ofen.recipe = "Brötchen";
  const meal = ["Brötchen", "Erdbeerschale", "Erdbeerschale"];
  expect(satisfied(game, meal)).toEqual([false, true, false]);
  game.devices.Ofen.ready = true;
  expect(satisfied(game, meal)).toEqual([true, true, false]);
  expect(nextStep(game, meal.slice(0, 2))).toBeNull();
});

test("start the first bread order at the grain basket", () => {
  expect(nextStep(kitchen(), ["Brötchen"])).toEqual({
    type: "produce",
    source: "Kornkorb",
    item: "Ähre",
  });
});

test("uses existing partial quantities and staged dough without counting anything twice", () => {
  const game = kitchen();
  game.board[1] = "Mehl";
  game.board[2] = "Ähre";
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "produce",
    source: "Kornkorb",
    item: "Ähre",
  });
  game.storage[1] = "Ähre";
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "move",
    from: 2,
    to: 49,
  });
  game.board[1] = "Teig";
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "move",
    from: 1,
    to: 31,
  });
  game.board[1] = null;
  game.devices.Ofen.inputs.push("Teig");
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "cook",
    device: "Ofen",
    recipe: "Brötchen",
  });
});

test("cooks cheese toast in the same oven and works on its cheese in parallel", () => {
  const game = kitchen();
  game.devices.Ofen = {
    inputs: [],
    recipe: "Brötchen",
    readyAt: 8000,
    ready: false,
  };
  expect(nextStep(game, ["Käsestulle"])).toEqual({
    type: "produce",
    source: "Milchkanne",
    item: "Milch",
  });
  game.storage[0] = "Käse";
  expect(nextStep(game, ["Käsestulle"])).toEqual({
    type: "wait",
    unit: "Ofen",
    until: 8000,
  });
  game.devices.Ofen.ready = true;
  expect(nextStep(game, ["Käsestulle"])).toEqual({
    type: "collect",
    device: "Ofen",
    to: 31,
  });
  game.devices.Ofen = {
    inputs: ["Brötchen"],
    recipe: null,
    readyAt: null,
    ready: false,
  };
  expect(nextStep(game, ["Käsestulle"])).toEqual({
    type: "move",
    from: 48,
    to: 31,
  });
});

test("picks the right variety and works on a second dish instead of a blocked source", () => {
  const game = kitchen();
  game.sources.Kornkorb = {
    item: "Ähre",
    charges: 0,
    capacity: 6,
    nextAt: 6000,
  };
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "wait",
    unit: "Kornkorb",
    until: 6000,
  });
  expect(nextStep(game, ["Brötchen", "Erdbeerschale"])).toEqual({
    type: "configure",
    source: "Obstkiste",
    item: "Erdbeere",
  });
  game.sources.Obstkiste.item = "Erdbeere";
  expect(nextStep(game, ["Erdbeerschale"])).toEqual({
    type: "produce",
    source: "Obstkiste",
    item: "Erdbeere",
  });
});

test("requests pending equipment, then sends a finished intermediate directly to the pot", () => {
  const game = kitchen();
  expect(nextStep(game, ["Tomatencremesuppe"])).toEqual({ type: "locked" });
  game.stage = 3;
  game.pending = ["Topf"];
  expect(nextStep(game, ["Tomatencremesuppe"])).toEqual({
    type: "claim",
    item: "Topf",
  });
  game.pending = [];
  game.board[14] = "Topf";
  game.devices.Topf = {
    inputs: ["Milch"],
    recipe: null,
    readyAt: null,
    ready: false,
  };
  game.board[12] = "Mixer";
  game.devices.Mixer = {
    inputs: [],
    recipe: "Tomatenpüree",
    readyAt: 4000,
    ready: true,
  };
  expect(nextStep(game, ["Tomatencremesuppe"])).toEqual({
    type: "collect",
    device: "Mixer",
    to: 14,
  });
  expect(nextStep(game, ["Tomatencremesuppe", "Croûtons"])).toEqual({
    type: "collect",
    device: "Mixer",
    to: 14,
  });
});

test("clears conflicting ingredients, leaving a correctly loaded part in place", () => {
  const game = kitchen();
  game.devices.Ofen.inputs = ["Teig", "Apfelstücke"];
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "unload",
    device: "Ofen",
    index: 1,
    to: 0,
  });
  game.devices.Ofen.inputs = ["Brötchen"];
  expect(satisfied(game, ["Brötchen"])).toEqual([false]);
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "unload",
    device: "Ofen",
    index: 0,
    to: 0,
  });
  game.devices.Ofen = {
    inputs: [],
    recipe: "Milchbrot",
    readyAt: 1,
    ready: true,
  };
  game.board[0] = "Teig";
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "collect",
    device: "Ofen",
    to: 1,
  });
});

test("frees board space without dropping food or displacing equipment", () => {
  const game = kitchen();
  game.board = game.board.map((item) => item ?? "Käse");
  game.board[1] = "Apfel";
  game.board[2] = "Apfel";
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "move",
    from: 1,
    to: 2,
  });
  game.board[2] = "Käse";
  expect(nextStep(game, ["Brötchen"])).toEqual({
    type: "move",
    from: 0,
    to: 48,
  });
  game.storage.fill("Käse");
  expect(nextStep(game, ["Brötchen"])).toEqual({ type: "space" });
});

test("on a full board, stage a ready ingredient to free a tile before sourcing the other one", () => {
  const game = kitchen();
  game.board = game.board.map((item) => item ?? "Käse");
  game.storage.fill("Käse");
  game.board[0] = "Teig";
  expect(nextStep(game, ["Apfelstrudel"])).toEqual({
    type: "move",
    from: 0,
    to: 31,
  });
  game.devices.Ofen.inputs = ["Brötchen"];
  expect(nextStep(game, ["Apfelstrudel"])).toEqual({
    type: "unload",
    device: "Ofen",
    index: 0,
    to: 0,
  });
});

test("never treats held parts as extra stock for both dishes", () => {
  const game = kitchen();
  game.board[0] = "Erdbeerschale";
  game.board[1] = "Teig";
  game.sources.Obstkiste.item = "Erdbeere";
  expect(nextStep(game, ["Beerenkuchen", "Erdbeerschale"])).toEqual({
    type: "produce",
    source: "Obstkiste",
    item: "Erdbeere",
  });
});

async function loadKitchen() {
  const wasm = await Bun.file(asset("game.wasm")).arrayBuffer();
  return loadEngine(wasm);
}

function act(
  engine: Engine,
  game: State,
  action: Action,
  now = game.now,
): State {
  const { state, error } = engine.apply(game, action, now);
  expect(error, JSON.stringify(action)).toBeNull();
  expect(engine.valid(state)).toBe(true);
  return state;
}

function prepare(engine: Engine, game: State, items: string[]): State {
  for (let turn = 0; turn < 70; turn++) {
    const hint = nextStep(game, items);
    if (!hint) {
      expect(satisfied(game, items).every(Boolean)).toBe(true);
      return game;
    }
    if (hint.type === "space" || hint.type === "locked") {
      throw new Error(`Blocked by ${hint.type} for ${items.join(", ")}`);
    }
    game =
      hint.type === "wait"
        ? act(engine, game, { type: "tick" }, hint.until)
        : act(engine, game, hint);
  }
  throw new Error(`Did not finish ${items.join(", ")} within 70 steps`);
}

function serveNext(engine: Engine, game: State): State {
  const order = game.orders.find((o) => o.final) ?? game.orders[0];
  return act(engine, prepare(engine, game, order.items), {
    type: "serve",
    id: order.id,
  });
}

test("the WebAssembly kitchen reaches the first renovation in 26 seconds of ideal inputs", async () => {
  const engine = await loadKitchen();
  const first = serveNext(engine, engine.newGame(0));
  expect(first.coins).toBe(4);
  expect(first.now).toBe(8000);
  const second = serveNext(engine, first);
  expect(second.coins).toBe(11);
  expect(second.now).toBe(26000);
});

test("follow hints from an empty kitchen through all three finales and the recipe book", async () => {
  const engine = await loadKitchen();
  let game = engine.newGame(0);
  for (const [index, prices] of catalog.costs.entries()) {
    const stage = index + 1;
    for (const [step, cost] of prices.entries()) {
      for (let guest = 0; game.coins < cost && guest < 30; guest++)
        game = serveNext(engine, game);
      expect(game.coins).toBeGreaterThanOrEqual(cost);
      game = act(engine, game, { type: "upgrade", stage, level: step + 1 });
    }
    expect(game.orders.find((o) => o.final)?.items).toEqual(
      catalog.finals[index],
    );
    game = serveNext(engine, game);
    expect(Number(game.stage)).toBe(stage + 1);
  }
  expect(game.challenge.progress).toEqual([]);
  expect(game.levels).toEqual([5, 5, 5]);

  // Keep the remaining guest on the board, reserving any dish we have
  // not encountered yet through the normal order and reward flow.
  for (const [, name] of catalog.dishes) {
    const item = String(name);
    if (!game.orders.some((o) => o.items.includes(item))) {
      game = act(engine, game, { type: "reserve", item });
      game = serveNext(engine, game);
    }
    const order = game.orders.find((o) => o.items.includes(item));
    if (!order) throw new Error(`Missing requested order for ${item}`);
    game = act(engine, prepare(engine, game, order.items), {
      type: "serve",
      id: order.id,
    });
  }
  expect(game.served.length).toBe(21);
  expect(game.challenge.medals).toContain("kitchens");
  expect(game.challenge.medals).toContain("specials");
});

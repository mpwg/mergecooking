// SPDX-License-Identifier: AGPL-3.0-or-later

import type { State } from "./engine";
import catalog from "./catalog.json" with { type: "json" };

export type Step =
  | { type: "produce"; source: string; item: string }
  | { type: "configure"; source: string; item: string }
  | { type: "move"; from: number; to: number }
  | { type: "cook"; device: string; recipe: string }
  | { type: "unload"; device: string; index: number; to: number }
  | { type: "collect"; device: string; to: number }
  | { type: "claim"; item: string }
  | { type: "wait"; unit: string; until: number }
  | { type: "space" }
  | { type: "locked" };

const recipes = new Map(
  [...catalog.prep, ...catalog.dishes].map(([stage, item, device, parts]) => [
    item as string,
    {
      stage: stage as number,
      device: device as string,
      parts: parts as string[],
    },
  ]),
);

const generators = new Map(
  catalog.sources.flatMap(([source, , items]) =>
    (items as string[]).map((item) => [item, source as string] as const),
  ),
);

type Piece =
  | { kind: "slot"; item: string; slot: number }
  | { kind: "output"; item: string; device: string; ready: boolean }
  | { kind: "input"; item: string; device: string; index: number };

function inventory(s: State): Piece[] {
  const stock: Piece[] = [];
  [...s.board, ...s.storage].forEach((item, slot) => {
    if (item && !(item in s.devices) && !(item in s.sources)) {
      stock.push({ kind: "slot", item, slot });
    }
  });
  for (const [device, { ready, recipe, inputs }] of Object.entries(s.devices)) {
    if (recipe) stock.push({ kind: "output", item: recipe, device, ready });
    inputs.forEach((item, index) =>
      stock.push({ kind: "input", item, device, index }),
    );
  }
  return stock;
}

function spendable(piece: Piece) {
  return piece.kind === "slot" || (piece.kind === "output" && piece.ready);
}

// Reserve a physical piece once for the current recipe tree. Prefer already
// loaded inputs, then loose or cooked portions before work in progress.
function take(
  stock: Piece[],
  item: string,
  device?: string,
): Piece | undefined {
  const candidates = stock.filter((p) => p.item === item);
  const piece =
    candidates.find((p) => p.kind === "input" && p.device === device) ??
    candidates.find(spendable) ??
    candidates[0];
  if (piece) stock.splice(stock.indexOf(piece), 1);
  return piece;
}

export function satisfied(s: State, items: string[]): boolean[] {
  const stock = inventory(s).filter(spendable);
  return items.map((item) => take(stock, item) !== undefined);
}

function best(steps: Step[]): Step | null {
  let fallback: Step | null = null;
  for (const step of steps) {
    if (step.type === "wait") {
      if (fallback?.type !== "wait" || step.until < fallback.until)
        fallback = step;
    } else if (step.type === "space" || step.type === "locked") {
      fallback ??= step;
    } else {
      return step;
    }
  }
  return fallback;
}

function freeBoard(s: State, stock: Piece[]): Step {
  const firstSlot = new Map<string, number>();
  const mergeable = new Set(
    [...recipes.values()]
      .filter((recipe) => recipe.device === "Brett" && recipe.stage <= s.stage)
      .map((recipe) => recipe.parts[0]),
  );
  for (const piece of stock) {
    if (piece.kind !== "slot" || !mergeable.has(piece.item)) continue;
    const from = firstSlot.get(piece.item);
    if (from !== undefined && from < s.board.length)
      return { type: "move", from, to: piece.slot };
    firstSlot.set(piece.item, piece.slot);
  }
  const empty = s.storage.indexOf(null);
  const spare = stock.find((p) => p.kind === "slot" && p.slot < s.board.length);
  if (empty >= 0 && spare?.kind === "slot") {
    return { type: "move", from: spare.slot, to: s.board.length + empty };
  }
  return { type: "space" };
}

export function nextStep(s: State, items: string[]): Step | null {
  const stock = inventory(s);
  const empty = [...s.board, ...s.storage].indexOf(null);

  function release(piece: Piece): Step {
    if (piece.kind === "input" && empty >= 0) {
      return {
        type: "unload",
        device: piece.device,
        index: piece.index,
        to: empty,
      };
    }
    if (piece.kind === "output") {
      if (!piece.ready)
        return {
          type: "wait",
          unit: piece.device,
          until: s.devices[piece.device].readyAt!,
        };
      if (empty >= 0)
        return { type: "collect", device: piece.device, to: empty };
    }
    return { type: "space" };
  }

  function install(item: string): Step {
    if (!s.pending.includes(item)) return { type: "locked" };
    return s.board.includes(null) ? { type: "claim", item } : { type: "space" };
  }

  function make(item: string): Step {
    const source = generators.get(item);
    if (source) {
      const unit = s.sources[source];
      if (!unit) return install(source);
      if (!unit.charges)
        return { type: "wait", unit: source, until: unit.nextAt! };
      if (!s.board.includes(null)) return { type: "space" };
      return {
        type: unit.item === item ? "produce" : "configure",
        source,
        item,
      };
    }
    const recipe = recipes.get(item);
    if (!recipe || recipe.stage > s.stage) return { type: "locked" };
    const { device, parts } = recipe;
    const unit = s.devices[device];
    if (device !== "Brett" && !unit) return install(device);

    // Allocate all siblings first so a ready ingredient won't be reused by
    // an earlier branch. Recursion follows the acyclic catalogue.
    const pieces = parts.map((part) => take(stock, part, device));
    const steps: Step[] = [];
    pieces.forEach((piece, i) => {
      if (!piece) steps.push(make(parts[i]));
      else if (piece.kind === "output" && !piece.ready)
        steps.push(release(piece));
      else if (piece.kind === "input" && piece.device !== device)
        steps.push(release(piece));
    });
    const preparation = best(steps);
    if (preparation && preparation.type !== "space") return preparation;
    if (device === "Brett") {
      const [a, b] = pieces;
      if (a?.kind === "slot" && b?.kind === "slot")
        return { type: "move", from: a.slot, to: b.slot };
      return { type: "space" };
    }

    const slot = s.board.indexOf(device);
    if (unit.recipe) {
      if (pieces.some((p) => p?.kind === "output" && p.device === device)) {
        return { type: "collect", device, to: slot };
      }
      return (
        preparation ??
        release({
          kind: "output",
          device,
          ready: unit.ready,
          item: unit.recipe,
        })
      );
    }
    const wrong = unit.inputs
      .map((_, i) => i)
      .filter(
        (index) =>
          !pieces.some(
            (p) =>
              p?.kind === "input" && p.device === device && p.index === index,
          ),
      );
    if (wrong.length) {
      // When both board and storage are full the engine accepts a direct
      // swap, provided that the remaining inputs match the target recipe.
      const swap = pieces.find((p) => p?.kind === "slot");
      if (empty < 0 && wrong.length === 1 && swap?.kind === "slot") {
        return { type: "unload", device, index: wrong[0], to: swap.slot };
      }
      return release({
        kind: "input",
        device,
        index: wrong[0],
        item: unit.inputs[wrong[0]],
      });
    }
    for (const piece of pieces) {
      if (piece?.kind === "output")
        return { type: "collect", device: piece.device, to: slot };
      if (piece?.kind === "slot")
        return { type: "move", from: piece.slot, to: slot };
    }
    return preparation ?? { type: "cook", device, recipe: item };
  }

  const meal = items.map((item) => take(stock, item));
  const steps: Step[] = [];
  meal.forEach((piece, i) => {
    if (!piece) steps.push(make(items[i]));
    else if (!spendable(piece)) steps.push(release(piece));
  });
  const step = best(steps);
  return step?.type === "space" ? freeBoard(s, stock) : step;
}

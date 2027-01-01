// SPDX-License-Identifier: AGPL-3.0-or-later
import { asset } from "./asset";
import { test, expect } from "bun:test";
import catalog from "../web/catalog.json";
test("all reachable food, machines, guests and upgrades have artwork and English names", async () => {
  const content = await import("../web/content").catch(() => null);
  expect(content).toBeTruthy();
  const ids = new Set<string>();
  for (const [, name, device, items] of [...catalog.prep, ...catalog.dishes]) {
    ids.add(name as string);
    if (device !== "Brett") ids.add(device as string);
    for (const item of items as string[]) ids.add(item);
  }
  for (const source of catalog.sources) ids.add(source[0] as string);
  expect(ids.size).toBe(42);
  for (const id of ids) {
    expect(content!.sprites[id], id).toBeDefined();
    expect(content!.english[id], id).toBeTruthy();
  }
  expect(content!.upgrades).toHaveLength(15);
});
test("locales use the same named placeholders and complete tutorial prompts", async () => {
  const catalog = await import("../web/messages").catch(() => null);
  expect(catalog).toBeTruthy();
  const messages = catalog!.messages;
  for (const [key, pair] of Object.entries(messages)) {
    const [german, english] = pair;
    const fields = (s: string) => s.match(/\{[a-z]+\}/gi)?.sort() ?? [];
    expect(german.trim(), key).toBeTruthy();
    expect(english.trim(), key).toBeTruthy();
    expect(fields(english), key).toEqual(fields(german));
  }
  expect(
    catalog!.translate("startCooking", true, {
      device: "Ofen",
      item: "Brötchen",
    }),
  ).toBe("Starte den Ofen für Brötchen.");
});
test("revisiting the bakery shows its own progress while the next upgrade goes to the café", async () => {
  const { chrome, side } = await import("../web/view");
  const { loadEngine } = await import("../web/engine");
  const engine = await loadEngine(
    await Bun.file(asset("game.wasm")).arrayBuffer(),
  );
  const state = engine.newGame();
  state.levels = [5, 1, 0];
  state.stage = 2;
  expect(chrome(state, 0)).toContain("100 %");
  expect(side(state)).toContain('data-act="upgradeRoom"');
});

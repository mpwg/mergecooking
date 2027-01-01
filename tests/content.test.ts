// SPDX-License-Identifier: AGPL-3.0-or-later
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

// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import type { GameStore } from "../web/store";

declare global {
  interface Window {
    game: GameStore<number>;
  }
}

test.beforeEach(async ({ context, page }) => {
  const bundle = execFileSync("bun", ["build", "web/store.ts"]);
  await context.route("http://localhost:4174/**", (route) =>
    route.request().url().endsWith("/store.js")
      ? route.fulfill({ contentType: "text/javascript", body: bundle })
      : route.fulfill({
          contentType: "text/html",
          body: "<title>Kitchen</title>",
        }),
  );
  await context.addInitScript(async () => {
    if (location.protocol !== "http:") return;
    const path = new URL("./store.js", location.href).href;
    const { GameStore }: typeof import("../web/store") = await import(path);
    window.game = new GameStore<number>((state) => Number.isSafeInteger(state));
  });
  await page.goto("http://localhost:4174/mergekitchen/");
  await page.waitForFunction(() => !!window.game);
});

test("a paid order survives reopening and a stale tab cannot overwrite it", async ({
  page,
  context,
}) => {
  const other = await context.newPage();
  await other.goto(page.url());
  await other.waitForFunction(() => !!window.game);
  expect(await page.evaluate(() => window.game.load())).toBeNull();
  expect(await other.evaluate(() => window.game.load())).toBeNull();
  await page.evaluate(() => window.game.save(4));
  expect(
    await other.evaluate(() => window.game.save(9).catch((e) => e.code)),
  ).toBe("stale");
  expect(await other.evaluate(() => window.game.load())).toBe(4);
  await other.evaluate(() => window.game.save(11));
  expect(
    await page.evaluate(() => window.game.save(5).catch((e) => e.code)),
  ).toBe("stale");
  await page.reload();
  await page.waitForFunction(() => !!window.game);
  expect(await page.evaluate(() => window.game.load())).toBe(11);
});

test("repair restores the last valid snapshot and preserves the unreadable save", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { game } = window;
    await game.load();
    await game.save(4);
    await game.save(11);
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const open = indexedDB.open("mergekitchen", 1);
      open.onupgradeneeded = () => open.result.createObjectStore("games");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => reject(open.error);
    });
    const corrupt = db.transaction("games", "readwrite");
    corrupt.objectStore("games").put({ schema: 99, state: 11 }, "current");
    await new Promise<void>(
      (resolve) => (corrupt.oncomplete = () => resolve()),
    );
    const warning = await game.load().catch((e) => [e.code, e.hasBackup]);
    const refused = await game.save(0).catch((e) => e.code);
    const repaired = await game.recover().catch((e) => e.code);
    const fresh = await game.load().catch((e) => e.code);
    const all = db.transaction("games").objectStore("games").getAll();
    const records = await new Promise<unknown[]>(
      (resolve) => (all.onsuccess = () => resolve(all.result)),
    );
    db.close();
    return { warning, refused, repaired, fresh, records };
  });
  expect(result.warning).toEqual(["damaged", true]);
  expect(result.refused).toBe("damaged");
  expect(result.repaired).toBe(4);
  expect(result.fresh).toBe(4);
  expect(result.records).toContainEqual({ schema: 99, state: 11 });
});

test("aborting a write keeps the previous payout and allows a retry", async ({
  page,
}) => {
  const result = await page.evaluate(async () => {
    const { game } = window;
    await game.load();
    await game.save(4);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function () {
      throw new DOMException("Out of space", "QuotaExceededError");
    };
    const error = await game.save(11).catch((e) => e.code);
    IDBObjectStore.prototype.put = put;
    const before = await game.load();
    await game.save(11);
    return { error, before, after: await game.load() };
  });
  expect(result).toEqual({ error: "unavailable", before: 4, after: 11 });
});

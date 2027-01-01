// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect, type Page } from "@playwright/test";
const tile = (page: Page, x: string) =>
  page.locator('#board [data-item="' + x + '"]');
async function pair(page: Page, item: string, drag = false) {
  let match = tile(page, item);
  if (drag) await match.first().dragTo(match.nth(1));
  else {
    await match.first().click();
    await match.nth(1).click();
  }
}
async function bake(page: Page) {
  await tile(page, "Teig").click();
  await tile(page, "Ofen").click();
  await page.locator('[data-cook="Brötchen"]').click();
  await expect(page.locator("[data-serve]")).toHaveCount(0);
  await expect(page.locator("[data-serve]")).toBeVisible({ timeout: 11500 });
}
test("a bun is made using both gestures and paid exactly once after a cold start", async ({
  page,
  context,
}) => {
  await page.goto("./");
  await expect(page.locator("#board button.cell")).toHaveCount(48);
  await tile(page, "Kornkorb").click();
  await tile(page, "Ähre").click();
  await tile(page, "Kornkorb").click();
  await expect(tile(page, "Ähre")).toHaveCount(1);
  await tile(page, "Ähre").click();
  for (let i = 0; i < 3; i++) await tile(page, "Kornkorb").click();
  await pair(page, "Ähre", true);
  await pair(page, "Ähre");
  await pair(page, "Mehl");
  await bake(page);
  await page.locator("[data-serve]").click();
  await expect(page.locator("#coins")).toHaveText("4");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator("#coins")).toHaveText("4");
  await expect(page.locator("#orders")).toContainText("Käsestulle");
  await expect(page.locator("[data-serve]")).toHaveCount(0);
});
test("support panels, source selection, book, storage and language", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator('[data-act="book"]').click();
  await expect(page.locator("dialog")).toContainText("Apfelstrudel");
  await page.keyboard.press("Escape");
  await page.locator('[data-act="switch:Obstkiste"]').click();
  await tile(page, "Obstkiste").click();
  await tile(page, "Erdbeere").click();
  await page.locator('.held [data-act="storage"]').click();
  await page.locator('[data-slot="48"]').click();
  await page.locator('nav [data-act="storage"]').click();
  await expect(page.locator("dialog")).toContainText("1 / 12");
  await page.keyboard.press("Escape");
  await page.locator('header [data-act="shop"]').click();
  await expect(page.locator("dialog")).toContainText("Auslage");
  await page.keyboard.press("Escape");
  await page.locator('[data-act="settings"]').click();
  await page.locator('[data-act="en"]').click();
  await page.reload();
  await expect(page.locator("#orders")).toContainText("Bread roll");
  await expect(page.locator("footer")).toContainText("All games");
});
test("small screens keep the board and navigation in reach in both orientations", async ({
  page,
}) => {
  await page.goto("./");
  await page.waitForSelector("#board");
  await page.evaluate(() => document.fonts.ready);
  for (const [width, height] of [
    [320, 568],
    [360, 740],
    [390, 844],
    [844, 390],
    [1024, 768],
    [1366, 768],
  ]) {
    await page.setViewportSize({ width, height });
    const geometry = await page.evaluate(() => {
      const rect = (css: string) =>
        document.querySelector(css)!.getBoundingClientRect();
      return {
        scroll: document.body.scrollWidth,
        first: rect(".cell").width,
        bottom: rect(".all").bottom,
        board: rect(".wood").bottom,
      };
    });
    expect.soft(geometry.scroll, width + " width").toBeLessThanOrEqual(width);
    expect.soft(geometry.first, width + " tile").toBeGreaterThanOrEqual(39);
    expect
      .soft(geometry.bottom, width + " navigation")
      .toBeLessThanOrEqual(height + 1);
    expect
      .soft(geometry.board, width + " board")
      .toBeLessThanOrEqual(height + 1);
  }
});
test("full recipe and appliance instructions, recovery after cancelling a drag", async ({
  page,
}) => {
  await page.goto("./");
  await expect(page.locator(".guide")).toContainText("Tippe auf den Kornkorb");
  await page.locator(".wish").click();
  await expect(page.locator("dialog")).toContainText("Teig");
  await page.keyboard.press("Escape");
  await tile(page, "Kornkorb").click();
  const grain = tile(page, "Ähre");
  await grain.hover();
  await page.mouse.down();
  await page.mouse.move(8, 10, { steps: 4 });
  await page.mouse.up();
  await expect(grain).toHaveAttribute("aria-pressed", "false");
  await tile(page, "Ofen").click();
  await expect(page.locator("dialog")).toContainText("Start");
});

test("tiny phones keep all three guest cards below the header and show the final guest", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("./");
  await page.waitForSelector("#board");
  await page.evaluate(
    async () =>
      new Promise<void>((resolve, reject) => {
        const o = indexedDB.open("mergekitchen", 1);
        o.onsuccess = () => {
          const db = o.result;
          const tx = db.transaction("games", "readwrite");
          const store = tx.objectStore("games");
          const read = store.get("current");
          read.onsuccess = () => {
            const v = read.result;
            Object.assign(v.state.sources.Kornkorb, {
              capacity: 8,
              charges: 8,
            });
            Object.assign(v.state, {
              levels: [5, 0, 0],
              delivered: 10,
              nextId: 14,
              orders: [
                { id: 11, items: ["Erdbeerschale"], final: false, reward: 2 },
                { id: 12, items: ["Käsestulle"], final: false, reward: 7 },
                { id: 13, items: ["Apfelstrudel"], reward: 8, final: true },
              ],
            });
            store.put(v, "current");
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await expect(page.locator("#orders .final")).toBeVisible();
  await expect(page.locator("#orders .final .ribbon")).toBeVisible();
  const y = await page
    .locator("#orders")
    .evaluate((el) => el.getBoundingClientRect().top);
  expect(y).toBeGreaterThanOrEqual(43);
});
test("the recipe book gives long German compounds a natural line break", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("./");
  await page.locator("[data-act=book]").click();
  await expect(
    page.locator('[data-act="recipe:Tomatencremesuppe"] wbr').first(),
  ).toBeAttached();
});

test("keyboard users can merge, undo a discard and return to the focused tile", async ({
  page,
}) => {
  await page.goto("./");
  const basket = tile(page, "Kornkorb");
  await basket.focus();
  for (let n = 1; n <= 2; n++) {
    await page.keyboard.press("Enter");
    await expect(tile(page, "Ähre")).toHaveCount(n);
  }
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Enter");
  await expect(tile(page, "Mehl")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await page.locator('[data-act="discard"]').click();
  await page.locator('[data-act="remove"]').click();
  await expect(tile(page, "Mehl")).toHaveCount(0);
  await page.locator('[data-act="undo"]').click();
  await expect(tile(page, "Mehl")).toHaveCount(1);
});

test("an ingredient can go directly from a full board's oven to storage", async ({
  page,
}) => {
  await page.goto("./");
  await page.waitForSelector("#board");
  await page.evaluate(
    async () =>
      new Promise<void>((resolve, reject) => {
        const o = indexedDB.open("mergekitchen", 1);
        o.onsuccess = () => {
          const db = o.result;
          const tx = db.transaction("games", "readwrite");
          const store = tx.objectStore("games");
          const read = store.get("current");
          read.onsuccess = () => {
            const v = read.result;
            v.state.board = v.state.board.map(
              (item: string | null) => item ?? "Apfel",
            );
            v.state.devices.Ofen.inputs = ["Teig"];
            store.put(v, "current");
          };
          tx.oncomplete = () => {
            db.close();
            resolve();
          };
          tx.onabort = () => reject(tx.error);
        };
      }),
  );
  await page.reload();
  await tile(page, "Ofen").click();
  await expect(page.locator('[data-act="unload:Ofen:0:48"]')).toBeVisible();
  await page.locator('[data-act="unload:Ofen:0:48"]').click();
  await page.locator("nav [data-act=storage]").click();
  await expect(page.locator('[data-slot="48"]')).toHaveAttribute(
    "data-item",
    "Teig",
  );
});

test("tablet header shows the game title and both utilities", async ({
  page,
}) => {
  await page.setViewportSize({ width: 768, height: 960 });
  await page.goto("./");
  await expect(page.locator("#board")).toBeVisible();
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator(".utilities .balance")).toBeVisible();
  await expect(page.locator(".utilities .round").last()).toBeVisible();
});

test("mobile feedback leaves the next recipe hint readable", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("./");
  await tile(page, "Kornkorb").click();
  await tile(page, "Ähre").click();
  await tile(page, "Kornkorb").click();
  await expect(page.locator("#notice")).toHaveClass("show");
  const geometry = await page.evaluate(() => ({
    guide: document.querySelector(".guide")!.getBoundingClientRect().top,
    feedback: document.querySelector("#notice")!.getBoundingClientRect().bottom,
  }));
  expect(geometry.feedback).toBeLessThan(geometry.guide);
});

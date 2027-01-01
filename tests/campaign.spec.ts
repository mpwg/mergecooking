// SPDX-License-Identifier: AGPL-3.0-or-later
import { asset } from "./asset";

import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { loadEngine, type Action } from "../web/engine";
import { nextStep } from "../web/guide";
import catalog from "../web/catalog.json" with { type: "json" };

test.describe("Play the campaign", () => {
  test.use({ reducedMotion: "reduce" });

  test("earn all 15 upgrades and serve all house menus using the visible controls", async ({
    page,
    context,
    browserName,
  }) => {
    test.setTimeout(300_000);
    if (browserName === "webkit")
      await page.setViewportSize({ width: 390, height: 844 });
    page.setDefaultTimeout(5000);
    // The local rules instance decides which buttons to press. All changes to
    // the browser game go through normal controls, including every purchase.
    const binary = new Uint8Array(await readFile(asset("game.wasm")));
    const engine = await loadEngine(binary.buffer);
    // Only fix the wall clock. WebKit needs animation frames to check that
    // controls are stable before clicking, even while kitchen time is frozen.
    const start = Date.UTC(2026, 0, 1);
    await page.clock.setFixedTime(start);
    let game = engine.newGame(start);
    const dialog = page.locator("dialog");
    const balance = page.locator("#coins");
    const cell = (slot: number) => page.locator(`#board [data-slot="${slot}"]`);
    const action = (name: string) => page.locator(`[data-act="${name}"]`);
    const machine = (id: string) => cell(game.board.indexOf(id));
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));

    await page.goto("./");
    await expect(balance).toHaveText("0");
    // Install once, then run all three kitchens from the offline build.
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
    });
    await expect
      .poll(() =>
        page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
      )
      .toBe(true);
    await context.setOffline(true);

    function advance(input: Action, now = game.now) {
      const result = engine.apply(game, input, now);
      expect(result.error, JSON.stringify(input)).toBeNull();
      game = result.state;
    }

    async function dismiss() {
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }

    async function serve() {
      const order = game.orders.find((o) => o.final) ?? game.orders[0];
      const id = order.id;
      for (let move = 0; move < 70; move++) {
        const step = nextStep(game, order.items);
        if (!step) {
          await action("serve:" + id).click();
          advance({ type: "serve", id });
          await expect(balance).toHaveText(String(game.coins));
          return;
        }
        switch (step.type) {
          case "wait": {
            await page.clock.setFixedTime(step.until);
            advance({ type: "tick" }, step.until);
            // Wait for the real UI timer to render the new kitchen state.
            const unit = machine(step.unit);
            const supply = game.sources[step.unit];
            if (supply)
              await expect(unit.locator(".charges")).toHaveText(
                String(supply.charges),
              );
            else await expect(unit.locator(".complete")).toBeVisible();
            continue;
          }
          case "produce":
            await machine(step.source).click();
            break;
          case "configure":
            await action("switch:" + step.source).click();
            break;
          case "move": {
            const target = game.board[step.to];
            await cell(step.from).click();
            await cell(step.to).click();
            if (target && game.devices[target]) await dismiss();
            break;
          }
          case "cook":
            await machine(step.device).click();
            await action(`cook:${step.device}:${step.recipe}`).click();
            await expect(dialog).toBeHidden();
            break;
          case "collect": {
            await machine(step.device).click();
            const target = game.board[step.to];
            if (target && game.devices[target]) {
              const transfer = action(`collect:${step.device}:${step.to}`);
              await transfer.click();
              await expect(transfer).toBeHidden();
              await dismiss();
            } else {
              await action("collect:" + step.device).click();
              await expect(dialog).toBeHidden();
            }
            break;
          }
          default:
            throw new Error(
              `Unexpected hint ${JSON.stringify(step)} for ${order.items.join(", ")}`,
            );
        }
        const previous = game.board;
        advance(step);
        if (nextStep(game, order.items)?.type === "wait") {
          // Wait for the persisted board before the next simulated jump.
          const index = game.board.findIndex(
            (value, i) => value !== previous[i],
          );
          if (index >= 0)
            await expect(cell(index)).toHaveAttribute(
              "data-item",
              game.board[index] ?? "",
            );
        }
      }
      throw new Error("Too many moves for one order");
    }

    for (const [room, costs] of catalog.costs.entries()) {
      await test.step("Complete restaurant " + (room + 1), async () => {
        for (const [i, cost] of costs.entries()) {
          while (game.coins < cost) await serve();
          await page.locator('header [data-act="shop"]').click();
          await action(`buy:${room}:${i + 1}`).click();
          advance({ type: "upgrade", stage: room + 1, level: i + 1 });
          await expect(dialog.locator("h3").first()).toContainText(
            (i + 1) * 20 + " %",
          );
          await dismiss();
          await expect(balance).toHaveText(String(game.coins));
        }
        const finale = page.locator("#orders .final");
        for (const dish of catalog.finals[room])
          await expect(finale).toContainText(dish);
        await serve();
        await expect(dialog).toContainText(
          ["Marktcafé", "Suppenküche", "Drei Küchen"][room],
        );
        await dismiss();
        await page.reload();
        await expect(balance).toHaveText(String(game.coins));
        await expect(page.locator("header")).toContainText(
          ["Marktcafé", "Suppenküche", "Endlosmodus"][room],
        );
      });
    }
    // Keep serving after the finale until each restaurant has counted.
    for (let i = 0; i < 30 && !game.challenge.medals.includes("kitchens"); i++)
      await serve();
    expect(game.challenge.medals).toContain("kitchens");
    await page.reload();
    await page.locator('header [data-act="shop"]').click();
    await expect(dialog.locator(".challenge")).toContainText(
      "Neue Speisekarte",
    );
    await expect(dialog.locator(".challenge")).toContainText("Drei Küchen");
    expect(errors).toEqual([]);
  });
});

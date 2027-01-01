// SPDX-License-Identifier: AGPL-3.0-or-later
import { asset } from "./asset";

import { readFile } from "node:fs/promises";
import { test, expect, type Locator } from "@playwright/test";
import { loadEngine, type Action } from "../web/engine";
import { nextStep } from "../web/guide";
import catalog from "../web/catalog.json" with { type: "json" };

test.describe("Play the campaign", () => {
  test.use({ reducedMotion: "reduce", viewport: { width: 390, height: 844 } });

  test("earn all 15 upgrades and serve all house menus using the visible controls", async ({
    page,
    context,
    browserName,
  }) => {
    test.setTimeout(300_000);
    page.setDefaultTimeout(5000);
    // The local rules instance decides which buttons to press. All changes to
    // the browser game go through normal controls, including every purchase.
    const binary = new Uint8Array(await readFile(asset("game.wasm")));
    const engine = await loadEngine(binary.buffer);
    // Advance kitchen time independently of rendering and UI timers.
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

    // Play both input paths to the end. Use native keyboard activation on
    // WebKit and the pointer on Chromium, including all shop purchases.
    async function activate(control: Locator) {
      if (browserName !== "webkit") return control.click();
      await expect(control).toBeVisible();
      await expect(control).toBeEnabled();
      await control.press("Enter");
    }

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
          await activate(action("serve:" + id));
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
            await activate(machine(step.source));
            break;
          case "configure":
            await activate(action("switch:" + step.source));
            await expect(machine(step.source)).toHaveAccessibleName(
              new RegExp(" · " + step.item + "$"),
            );
            break;
          case "move": {
            const target = game.board[step.to];
            await activate(cell(step.from));
            await activate(cell(step.to));
            if (target && game.devices[target]) await dismiss();
            break;
          }
          case "cook":
            await activate(machine(step.device));
            await activate(action(`cook:${step.device}:${step.recipe}`));
            await expect(dialog).toBeHidden();
            break;
          case "collect": {
            await activate(machine(step.device));
            const target = game.board[step.to];
            if (target && game.devices[target]) {
              const transfer = action(`collect:${step.device}:${step.to}`);
              await activate(transfer);
              await expect(transfer).toBeHidden();
              await dismiss();
            } else {
              await activate(action("collect:" + step.device));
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
        if (step.type === "produce" || step.type === "move") {
          // Wait for the saved board before sending the next input.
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
          await activate(page.locator('header [data-act="shop"]'));
          await activate(action(`buy:${room}:${i + 1}`));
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
    await activate(page.locator('header [data-act="shop"]'));
    await expect(dialog.locator(".challenge")).toContainText(
      "Neue Speisekarte",
    );
    await expect(dialog.locator(".challenge")).toContainText("Drei Küchen");
    expect(errors).toEqual([]);
  });
});

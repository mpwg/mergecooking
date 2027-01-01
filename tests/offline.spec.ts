// SPDX-License-Identifier: AGPL-3.0-or-later
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { expect, test as base, type Page } from "@playwright/test";

type Kitchen = {
  url: string;
  publish: (build: string, damaged?: boolean) => void;
  failedDownload: Promise<void>;
};

function release(build: string, damaged = false) {
  const files = new Map([
    ["index.html", "<title>" + build + "</title>"],
    ["client.js", execFileSync("bun", ["build", "web/offline.ts"]).toString()],
    ["meal.txt", "Soup " + build],
  ]);
  const assets = Object.fromEntries(
    [...files].map(([key, data]) => [
      key,
      createHash("sha256").update(data).digest("hex"),
    ]),
  );
  const worker = execFileSync("bun", [
    "build",
    "web/sw.ts",
    "--format=iife",
    "--define",
    "__BUILD_ID__:" + JSON.stringify(build),
    "--define",
    "__ASSETS__:" + JSON.stringify(assets),
  ]);
  files.set("sw.js", worker.toString());
  if (damaged) files.set("meal.txt", "Incomplete download");
  return files;
}

// Use a fresh loopback origin for each installation. Service workers must hit
// the real network, including the deliberately corrupted update response.
const test = base.extend<{ kitchen: Kitchen }>({
  kitchen: async ({}, use) => {
    const neighbor = release("Neighbor");
    let kitchen = release("A");
    const failed = Promise.withResolvers<void>();
    const server = createServer((request, response) => {
      const [, game, file] = new URL(
        request.url!,
        "http://localhost",
      ).pathname.split("/");
      const files =
        game === "mergekitchen"
          ? kitchen
          : game === "neighbor"
            ? neighbor
            : undefined;
      const body = files?.get(file || "index.html");
      response.writeHead(body ? 200 : 404, {
        "Cache-Control": "no-store",
        "Content-Type": file?.endsWith(".js") ? "text/javascript" : "text/html",
      });
      response.end(body);
      if (body === "Incomplete download") failed.resolve();
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing test port");
    try {
      await use({
        url: "http://127.0.0.1:" + address.port + "/mergekitchen/",
        failedDownload: failed.promise,
        publish: (build, damaged) => {
          kitchen = release(build, damaged);
        },
      });
    } finally {
      server.closeAllConnections();
      server.close();
    }
  },
});

async function openGame(page: Page, url: string) {
  await page.goto(url);
  await page.evaluate(async () => {
    const path = new URL("./client.js", location.href).href;
    const { startOffline }: typeof import("../web/offline") = await import(
      path
    );
    startOffline(
      () => {
        const pending = document.body.hasAttribute("data-unsaved");
        if (pending) document.body.setAttribute("data-deferred", "true");
        return !pending;
      },
      (ready) => {
        document.body.dataset.ready = String(ready);
      },
    );
  });
}

async function play(page: Page, url: string) {
  await openGame(page, url);
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
}

test("a failed first installation retries when the network returns", async ({
  kitchen,
  page,
}) => {
  kitchen.publish("A", true);
  await openGame(page, kitchen.url);
  await kitchen.failedDownload;
  await page.waitForFunction(
    async () => !(await navigator.serviceWorker.getRegistration()),
  );
  await expect(page.locator("body")).toHaveAttribute("data-ready", "false");
  kitchen.publish("A");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.locator("body")).toHaveAttribute("data-ready", "true");
});

test("a complete release opens offline with a query and keeps unknown requests out of scope", async ({
  kitchen,
  page,
  context,
}) => {
  await play(page, kitchen.url);
  await expect(page).toHaveTitle("A");
  await page.close();
  await context.setOffline(true);
  const reopened = await context.newPage();
  await play(reopened, kitchen.url + "?from=shelf");
  await expect(reopened).toHaveTitle("A");
  expect(
    await reopened.evaluate(async () => (await fetch("./meal.txt")).text()),
  ).toBe("Soup A");
  expect(
    await reopened.evaluate(() =>
      fetch("./unknown").then(
        () => true,
        () => false,
      ),
    ),
  ).toBe(false);
});

test("a bad download leaves the last verified release playable", async ({
  kitchen,
  page,
  context,
}) => {
  await play(page, kitchen.url);
  kitchen.publish("B", true);
  const state = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    const update = new Promise<string>((resolve) => {
      registration.onupdatefound = () => {
        const worker = registration.installing!;
        worker.onstatechange = () => {
          if (worker.state !== "installing") resolve(worker.state);
        };
      };
    });
    await registration.update();
    return update;
  });
  expect(state).toBe("redundant");
  await context.setOffline(true);
  await page.reload();
  await expect(page).toHaveTitle("A");
  expect(
    await page.evaluate(async () => (await fetch("./meal.txt")).text()),
  ).toBe("Soup A");
});

test("both tabs switch once after the last save and a second installed game still works offline", async ({
  kitchen,
  page,
  context,
}) => {
  const neighbor = await context.newPage();
  await neighbor.goto(new URL("../neighbor/", kitchen.url).href);
  await neighbor.evaluate(async () => {
    await navigator.serviceWorker.register("./sw.js");
    await navigator.serviceWorker.ready;
    localStorage.setItem("neighbor:points", "8");
  });
  const other = await context.newPage();
  await play(page, kitchen.url);
  await play(other, kitchen.url);
  await other.evaluate(() =>
    document.body.toggleAttribute("data-unsaved", true),
  );
  let visits = 0;
  page.on("framenavigated", () => {
    visits++;
  });
  other.on("framenavigated", () => {
    visits++;
  });
  kitchen.publish("B");
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.ready).waiting,
    null,
    { timeout: 8000 },
  );
  await expect(page).toHaveTitle("A");
  await expect(other.locator("body")).toHaveAttribute("data-deferred", "true");
  await expect(other).toHaveTitle("A");
  await other.evaluate(() => document.body.removeAttribute("data-unsaved"));
  await expect(page).toHaveTitle("B", { timeout: 8000 });
  await expect(other).toHaveTitle("B", { timeout: 8000 });
  expect(visits).toBe(2);
  await context.setOffline(true);
  expect(
    await page.evaluate(async () => (await fetch("./meal.txt")).text()),
  ).toBe("Soup B");
  await neighbor.reload();
  await expect(neighbor).toHaveTitle("Neighbor");
  expect(
    await neighbor.evaluate(() => localStorage.getItem("neighbor:points")),
  ).toBe("8");
});

// SPDX-License-Identifier: AGPL-3.0-or-later
import { asset } from "./asset";
import { test, expect } from "bun:test";
test("the release includes a complete offline game and local licenses", async () => {
  for (const name of [
    "index.html",
    "game.wasm",
    "app.js",
    "sw.js",
    "style.css",
    "manifest.webmanifest",
    "icon-192.png",
    "icon-512.png",
    "LICENSE",
    "lucide.txt",
    "nunito.txt",
    "fredoka.txt",
  ]) {
    expect(await Bun.file(asset(name)).exists(), name).toBe(true);
  }
  const manifest = await Bun.file("dist/manifest.webmanifest").json();
  expect(manifest.id).toBe("/mergekitchen/");
  expect(manifest.start_url).toBe(manifest.scope);
  const sw = await Bun.file("dist/sw.js").text();
  for (const p of [
    "game.wasm",
    "index.html",
    "app.js",
    "style.css",
    "art/bakery.webp",
    "art/pantry.webp",
  ])
    expect(sw).toContain(p);
});

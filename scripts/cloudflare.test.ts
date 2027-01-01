// SPDX-License-Identifier: AGPL-3.0-or-later
import { test, expect } from "bun:test";
import { readFile } from "node:fs/promises";
const build = "r-123456789abc";
const wasm = build + "/game.wasm";
const sample = new Map([
  [wasm, Buffer.from([0, 97, 115, 109])],
  ["index.html", Buffer.from("entry")],
]);
test("manifest scopes file names to the game and refuses development assets", async () => {
  const api = await import("./cloudflare").catch(() => null);
  expect(api).toBeTruthy();
  const data = api!.assetManifest(sample);
  expect(data["/mergekitchen/" + wasm].size).toBe(4);
  expect(data["/mergekitchen/" + wasm].hash).toMatch(/^[a-f0-9]{32}$/);
  for (const path of [
    "../index.html",
    "game.wasm",
    "r-123456789abc/../../secret",
    "/busbande/",
    "art/foo.png",
    "r-123456789abc/.env",
  ])
    expect(() =>
      api!.assetManifest(new Map([[path, Buffer.from("x")]])),
    ).toThrow();
});
test("verify the HTML alias, exact bytes, MIME and cache of every response", async () => {
  const api = await import("./cloudflare").catch(() => null);
  expect(api).toBeTruthy();
  const checked: string[] = [];
  const responses = async (url: string) => {
    checked.push(url);
    const binary = url.endsWith(".wasm");
    return new Response(binary ? sample.get(wasm) : "entry", {
      headers: {
        "cache-control": binary
          ? "public, max-age=31536000, immutable, no-transform"
          : "no-cache, no-transform",
        "content-type": binary ? "application/wasm" : "text/html",
      },
    });
  };
  await api!.verifyLive(sample, responses);
  expect(checked.sort()).toEqual(
    ["", "index.html", wasm].map(
      (p) => "https://games.gehri.xyz/mergekitchen/" + p,
    ),
  );
  for (const failure of ["cache", "mime", "bytes"]) {
    await expect(
      api!.verifyLive(sample, async (url) => {
        const r = await responses(url);
        if (failure === "cache") r.headers.delete("cache-control");
        if (failure === "mime") r.headers.set("content-type", "text/plain");
        if (failure === "bytes")
          return new Response("wrong", { headers: r.headers });
        return r;
      }),
    ).rejects.toThrow();
  }
});
test("worker rules keep mutable entry files fresh and cache only versioned assets", async () => {
  const headers = await readFile("cloudflare/_headers", "utf8");
  for (const path of [
    "",
    "index.html",
    "sw.js",
    "icon-192.png",
    "icon-512.png",
    "manifest.webmanifest",
  ])
    expect(headers).toContain(
      "/mergekitchen/" + path + "\n  Cache-Control: no-cache, no-transform",
    );
  expect(headers).toContain(
    "/mergekitchen/:release/*\n  Cache-Control: public, max-age=31536000, immutable, no-transform",
  );
});

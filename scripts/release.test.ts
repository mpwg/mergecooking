// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, test } from "bun:test";
import { assetPath } from "../web/engine";
import { buildLayout, rewriteEntry } from "./release";

const head = "0123456789abcdef0123456789abcdef01234567";
const local = { head, version: "1.0.0", cargoVersion: "1.0.0" };
const release = { ...local, tag: "v1.0.0", revision: head };

test("developer builds identify their source and keep the flat asset layout", async () => {
  const build = buildLayout(local);
  expect(build.version).toBe("1.0.0-dev+g0123456789ab");
  expect(build.prefix).toBe("");
  expect(assetPath("game.wasm")).toBe("./game.wasm");
  const html = await Bun.file("public/index.html").text();
  expect(rewriteEntry(html, build.prefix)).toBe(html);
});

test("stable releases isolate assets by commit while preserving PWA URLs", async () => {
  const build = buildLayout(release);
  expect(build.version).toBe("1.0.0");
  expect(build.prefix).toBe("r-0123456789ab/");
  const html = rewriteEntry(
    await Bun.file("public/index.html").text(),
    build.prefix,
  );
  for (const file of ["app.js", "style.css", "fredoka.woff2"])
    expect(html).toContain('"./r-0123456789ab/' + file + '"');
  for (const file of ["manifest.webmanifest", "icon-192.png"])
    expect(html).toContain('"./' + file + '"');
});

test("reject partial release metadata, source mismatches and unstable versions", () => {
  for (const invalid of [
    { revision: undefined },
    { tag: undefined },
    { tag: "" },
    { tag: "1.0.0" },
    { tag: "v1.0.1" },
    { revision: "0".repeat(40) },
    { revision: head.slice(0, 12) },
    { cargoVersion: "1.0.1" },
    { head: "bad", revision: "bad" },
    ...["01.0.0", "1.0", "1.0.0-rc.1", "1.0.0+build"].map((version) => ({
      version,
      cargoVersion: version,
      tag: "v" + version,
    })),
  ])
    expect(() => buildLayout({ ...release, ...invalid })).toThrow();
});

// SPDX-License-Identifier: AGPL-3.0-or-later
import { createHash } from "node:crypto";
import { extname, join } from "node:path";
import { readFile } from "node:fs/promises";
import { stableFiles } from "./release";

const prefix = "/mergekitchen/";
const stable = [...stableFiles];
type Assets = Map<string, Buffer>;
export function assetManifest(files: Assets) {
  const entries: Record<string, { hash: string; size: number }> = {};
  for (const [file, body] of files) {
    if (
      !stable.includes(file) &&
      !/^r-[a-f0-9]{12}\/(?:art\/)?[a-z0-9_-]+(?:\.[a-z0-9]+)?$/i.test(file)
    )
      throw Error("Invalid release path: " + file);
    const hash = createHash("sha256")
      .update(body.toString("base64") + extname(file).slice(1))
      .digest("hex")
      .slice(0, 32);
    entries[prefix + file] = { hash, size: body.byteLength };
  }
  return entries;
}
export async function publishedFiles(root: string) {
  const files: Assets = new Map();
  for (const path of Array.from(
    new Bun.Glob("**/*").scanSync({ cwd: root, onlyFiles: true }),
  ).sort()) {
    files.set(path, await readFile(join(root, path)));
  }
  const sw = files.get("sw.js")?.toString();
  if (
    !sw ||
    !stable.every((file) => files.has(file)) ||
    ![...files.keys()].some((path) => path.endsWith("/game.wasm"))
  )
    throw Error("Incomplete release");
  assetManifest(files);
  for (const [path, bytes] of files) {
    if (path === "sw.js") continue;
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (!sw.includes(hash) || !sw.includes(path))
      throw Error("Not covered by the offline manifest: " + path);
  }
  return files;
}
export async function verifyLive(
  files: Assets,
  request: (url: string) => Promise<Response>,
) {
  const index = files.get("index.html");
  if (!index) throw Error("Missing HTML");
  const deployed = new Map(files);
  deployed.set("", index);
  await Promise.all(
    [...deployed].map(async ([name, local]) => {
      const response = await request("https://games.gehri.xyz" + prefix + name);
      const cache =
        response.headers.get("cache-control")?.toLowerCase().split(/,\s*/) ??
        [];
      const expected = name.includes("/")
        ? ["immutable", "max-age=31536000"]
        : ["no-cache"];
      if (
        !response.ok ||
        ![...expected, "no-transform"].every((k) => cache.includes(k))
      )
        throw Error(
          "Invalid release response for " +
            (name || prefix) +
            " (" +
            response.status +
            ", " +
            cache +
            ")",
        );
      const mime = response.headers.get("content-type")?.split(";")[0];
      const expectedMime = name.endsWith(".wasm")
        ? "application/wasm"
        : name.endsWith(".webmanifest")
          ? "application/manifest+json"
          : name === "" || name === "index.html"
            ? "text/html"
            : null;
      if (expectedMime && mime !== expectedMime)
        throw Error("Incorrect MIME type for " + name + ": " + mime);
      if (!local.equals(Buffer.from(await response.arrayBuffer())))
        throw Error("Published bytes do not match " + (name || prefix));
    }),
  );
}
if (import.meta.main) {
  const files = await publishedFiles(process.argv[3] || "dist");
  switch (process.argv[2]) {
    case "--manifest":
      console.log(JSON.stringify({ manifest: assetManifest(files) }));
      break;
    case "--verify":
      await verifyLive(files, (url) =>
        fetch(url, {
          redirect: "error",
          cache: "no-store",
          signal: AbortSignal.timeout(20000),
        }),
      );
      console.log(
        "Verified " +
          (files.size + 1) +
          " public URLs, cache directives and release bytes.",
      );
      break;
    default:
      throw Error("Choose --manifest or --verify");
  }
}

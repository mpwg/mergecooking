// SPDX-License-Identifier: AGPL-3.0-or-later
import { cp, copyFile, mkdir, rm, readdir } from "node:fs/promises";
import { $ } from "bun";
import { version } from "../package.json";

await $`cargo build --release --target wasm32-unknown-unknown`;
const sha = (await $`git rev-parse HEAD`.text()).trim();
async function bundle(
  entry: string,
  name: string,
  define: Record<string, string>,
) {
  const result = await Bun.build({
    entrypoints: ["web/" + entry + ".ts"],
    target: "browser",
    minify: true,
    define,
  });
  if (!result.success) throw new AggregateError(result.logs, "Build failed");
  await Bun.write("dist/" + name + ".js", result.outputs[0]);
}
const directory = "dist";
await mkdir(directory, { recursive: true });
for (const file of await readdir(directory)) {
  if (file !== "game.wasm")
    await rm(directory + "/" + file, { recursive: true });
}
await cp("public", directory, { recursive: true });
await copyFile(
  "target/wasm32-unknown-unknown/release/mergekitchen.wasm",
  "dist/game.wasm",
);
for (const name of ["fredoka", "nunito"]) {
  const dir = "node_modules/@fontsource-variable/" + name;
  await copyFile(
    dir + "/files/" + name + "-latin-wght-normal.woff2",
    "dist/" + name + ".woff2",
  );
  await copyFile(dir + "/LICENSE", "dist/" + name + ".txt");
}
await copyFile("node_modules/lucide/LICENSE", "dist/lucide.txt");
await copyFile("LICENSE", "dist/LICENSE");
await copyFile("THIRD_PARTY.md", "dist/THIRD_PARTY.md");
await bundle("main", "app", {
  __COMMIT__: JSON.stringify(sha),
  __VERSION__: JSON.stringify(version),
});
const files: Record<string, string> = {};
for await (const path of Array.from(
  new Bun.Glob("**/*").scanSync({ cwd: directory, onlyFiles: true }),
).sort()) {
  files[path] = new Bun.CryptoHasher("sha256")
    .update(await Bun.file(directory + "/" + path).arrayBuffer())
    .digest("hex");
}
const id = new Bun.CryptoHasher("sha256")
  .update(JSON.stringify(files))
  .update(await Bun.file("web/sw.ts").text())
  .digest("hex");
await bundle("sw", "sw", {
  __BUILD_ID__: JSON.stringify(id),
  __ASSETS__: JSON.stringify(files),
});
console.log(
  "Built MergeKitchen",
  version,
  sha.slice(0, 12),
  Object.keys(files).length,
  "offline resources",
);

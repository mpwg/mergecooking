// SPDX-License-Identifier: AGPL-3.0-or-later
import { cp, copyFile, mkdir, rm, readdir } from "node:fs/promises";
import { $ } from "bun";
import { version as packageVersion } from "../package.json";
import { buildLayout, rewriteEntry, stableFiles } from "./release";

const sha = (await $`git rev-parse HEAD`.text()).trim();
const cargo = Bun.TOML.parse(await Bun.file("Cargo.toml").text()) as {
  package: { version: string };
};
const { version, prefix } = buildLayout({
  head: sha,
  version: packageVersion,
  cargoVersion: cargo.package.version,
  tag: process.env.RELEASE_TAG,
  revision: process.env.SOURCE_REVISION,
});
await $`cargo build --locked --release --target wasm32-unknown-unknown`;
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
  await Bun.write(directory + "/" + name + ".js", result.outputs[0]);
}
const directory = "dist";
await mkdir(directory, { recursive: true });
for (const file of await readdir(directory)) {
  if (prefix || file !== "game.wasm")
    await rm(directory + "/" + file, { recursive: true });
}
const assets = directory + "/" + prefix;
await mkdir(assets, { recursive: true });
for (const name of await readdir("public")) {
  const file = "public/" + name;
  if (name === "index.html") {
    await Bun.write(
      directory + "/index.html",
      rewriteEntry(await Bun.file(file).text(), prefix),
    );
  } else {
    await cp(
      file,
      stableFiles.has(name) ? directory + "/" + name : assets + name,
      { recursive: true },
    );
  }
}
await copyFile(
  "target/wasm32-unknown-unknown/release/mergekitchen.wasm",
  assets + "game.wasm",
);
for (const name of ["fredoka", "nunito"]) {
  const dir = "node_modules/@fontsource-variable/" + name;
  await copyFile(
    dir + "/files/" + name + "-latin-wght-normal.woff2",
    assets + name + ".woff2",
  );
  await copyFile(dir + "/LICENSE", assets + name + ".txt");
}
await copyFile("node_modules/lucide/LICENSE", assets + "lucide.txt");
await copyFile("LICENSE", assets + "LICENSE");
await copyFile("THIRD_PARTY.md", assets + "THIRD_PARTY.md");
await bundle("main", prefix + "app", {
  __ASSET_PREFIX__: JSON.stringify("./" + prefix),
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

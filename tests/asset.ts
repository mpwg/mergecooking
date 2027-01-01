// SPDX-License-Identifier: AGPL-3.0-or-later
import { readFileSync } from "node:fs";
import { stableFiles } from "../scripts/release";

// Exercise the same package the browser sees for both development and tags.
export function asset(name: string) {
  const html = readFileSync("dist/index.html", "utf8");
  const script = html.match(/src="\.\/(r-[a-f0-9]{12}\/)?app\.js"/);
  if (!script) throw Error("Missing packaged game entry");
  return "dist/" + (stableFiles.has(name) ? "" : (script[1] ?? "")) + name;
}

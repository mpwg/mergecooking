// SPDX-License-Identifier: AGPL-3.0-or-later
interface BuildSource {
  version: string;
  cargoVersion: string;
  head: string;
  tag?: string;
  revision?: string;
}

export function buildLayout({
  version,
  cargoVersion,
  head,
  tag,
  revision,
}: BuildSource) {
  if (!/^[a-f0-9]{40}$/.test(head))
    throw new Error("Expected a full Git commit ID");
  if (version !== cargoVersion)
    throw new Error("Cargo.toml and package.json versions differ");
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
    throw new Error("Expected a stable package version X.Y.Z");
  const short = head.slice(0, 12);
  if (tag === undefined && revision === undefined)
    return { version: version + "-dev+g" + short, prefix: "" };
  if (tag !== "v" + version)
    throw new Error("RELEASE_TAG must match v" + version);
  if (revision !== head)
    throw new Error(
      "SOURCE_REVISION must match the full checked-out Git commit",
    );
  return { version, prefix: "r-" + short + "/" };
}

// These URLs keep their identities across updates and home-screen installs.
export const stableFiles = new Set([
  "index.html",
  "manifest.webmanifest",
  "icon-192.png",
  "icon-512.png",
  "sw.js",
]);

export function rewriteEntry(html: string, prefix: string) {
  if (!prefix) return html;
  return new HTMLRewriter()
    .on("[href], [src]", {
      element(element) {
        for (const attr of ["href", "src"]) {
          const path = element.getAttribute(attr);
          if (!path?.startsWith("./") || stableFiles.has(path.slice(2)))
            continue;
          element.setAttribute(attr, "./" + prefix + path.slice(2));
        }
      },
    })
    .transform(html);
}

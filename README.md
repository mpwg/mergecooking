<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->

# MergeKitchen

Grow a bakery into a market café and a soup kitchen. Serve guests, pay for five upgrades per restaurant and finish each house specialty to open the next location. All three share one board and twelve storage slots. The last specialty starts endless play with 21 collectible dishes and rotating challenges.

## Run locally

Use a Git checkout with a commit, [Bun](https://bun.sh/) stable and [rustup](https://rustup.rs/). The build reads the Git revision for the in-game source link. Run commands from the repository root.

```sh
rustup toolchain install stable --profile minimal --component rustfmt,clippy --target wasm32-unknown-unknown
bun install --frozen-lockfile
bun run start
```

Open [MergeKitchen on localhost](http://localhost:4173/mergekitchen/). The server binds to localhost. Set `PORT` to change the port. The game expects the path `/mergekitchen/`, including the trailing slash.

`bun run start` builds and serves the production files. To serve an existing build use `bun run serve`. Run `bun run build` again after changing the source. It compiles the Rust core, bundles the TypeScript entry points and prepares the offline resources in `dist/`.

## Play

1. Tap the wheat basket four times. Merge matching wheat into two portions of flour, then merge the flour to make dough.
2. Move the dough into the oven. Choose the bread roll and start cooking. You can work on other ingredients while it bakes.
3. Serve the roll directly from the oven for four coins. The next guest wants cheese toast. Make another roll, combine two portions of milk into cheese and cook the roll with the cheese. Both orders together pay for the display case.

| Action                           | Controls                                                                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Move, merge or load an appliance | Drag the ingredient onto the destination, or tap the two tiles in order. Select the same tile again to cancel.                     |
| Use the keyboard                 | Navigate the board with the arrow keys. Use Tab to move between controls, Enter or Space to activate and Escape to close a dialog. |
| Get ingredients                  | Tap a source. Each source recharges independently. Use the small switch on a crate to choose its other ingredient.                 |
| Find the next step               | Open an order for the recipe. Check the recipe book for other dishes and their ingredients.                                        |
| Make space                       | Merge a pair, serve a finished dish or move an ingredient to storage. Finished food stays ready until you use it.                  |
| Adjust preferences               | In Settings, choose German or English, set the volume and toggle hints. Fullscreen is available on supported browsers.             |

## Install and resume

Open the game once online on a secure origin or localhost. Check for **Ready offline** in Settings before disconnecting. Use the browser's install command where available. In Safari on iPhone or iPad, use Share and **Add to Home Screen**. Open the installed game once with a connection so it can cache the resources in that context.

Progress is local to the current browser profile and origin. Changing the port, switching browser profiles or opening a separate installation can give you a different save. Clearing site data removes local progress. Keep the same installation when returning to the game.

The game stores completed actions in IndexedDB and keeps a previous snapshot for recovery. A stale tab cannot overwrite newer progress. Preferences are stored separately. Cooking times and source charges catch up when you return. The service worker verifies each build and waits for active clients to reach a safe point before switching versions.

## Verify a checkout

Playwright also needs a current Node.js LTS runtime. Install its bundled Chromium and WebKit browsers once and repeat after upgrading Playwright. On Linux, add `--with-deps` to the browser installation to install system libraries if needed.

```sh
bunx playwright install chromium webkit
bun run spdx
cargo fmt --all -- --check
cargo clippy --locked --all-targets -- -D warnings
cargo clippy --locked --target wasm32-unknown-unknown --lib -- -D warnings
cargo test --locked
bun run typecheck
bun run build
bun run unit
bun run e2e
```

Build before running the Bun tests. They play a guided campaign through the packaged WebAssembly module. Playwright starts the local server on port 4173 or reuses one already there. Keep that port free of unrelated applications. The browser checks cover interactions, storage and offline updates in Chromium and WebKit. Check touch input, rotation and home-screen installation on physical devices separately.

## Release builds

A release tag must match the stable package and Cargo versions. The following commands build the first release from its exact checkout and print the upload manifest. They do not publish anything.

```sh
RELEASE_TAG=v1.0.0 SOURCE_REVISION="$(git rev-parse HEAD)" bun run build
bun scripts/cloudflare.ts --manifest
```

Tag CI archives the tested package. Publishing uses Cloudflare Workers Static Assets for the `mergekitchen` Worker on `games.gehri.xyz/mergekitchen/*`. Upload only the public files listed in the manifest, with the rules in `cloudflare/_headers` and an internal rewrite from `/mergekitchen/` to `/mergekitchen/index.html`. Preserve the previous verified release's versioned assets on subsequent updates. Keep the installation path and the IndexedDB schema compatible across upgrades. After publication, `bun scripts/cloudflare.ts --verify` compares the current build to the live URLs before browser checks and catalog registration.

## Source map

| Location                                      | Responsibility                                                                            |
| --------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `src/`                                        | Rust rules, timers, equipment, orders, upgrades, challenges and the WebAssembly interface |
| `web/catalog.json`                            | Shared source, ingredient, recipe, reward and upgrade data                                |
| `web/engine.ts`, `web/guide.ts`               | Typed bridge to the game state and the next-step recipe hints                             |
| `web/store.ts`, `web/offline.ts`, `web/sw.ts` | Transactional saves, offline availability and version changes                             |
| `public/`, `web/`                             | Game artwork, install manifest, controls, localized text and presentation                 |
| `scripts/`, `tests/`                          | Build and development tools, unit tests and browser scenarios                             |

The project is licensed under [AGPL-3.0-or-later](LICENSE). See [third-party notices](THIRD_PARTY.md) and [art production notes](ART.md). The [verification workflow](.github/workflows/check.yml) builds and tests locally on its runner. It has no publishing step.

See the [local acceptance report](docs/qa/README.md) for tested flows, screenshots, performance samples and outstanding device checks.

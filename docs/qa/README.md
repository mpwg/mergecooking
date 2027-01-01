<!-- SPDX-License-Identifier: AGPL-3.0-or-later -->
# MergeKitchen 1.0.0 local acceptance

The game build at `887a3605b9e3` runs under `/mergekitchen/` on localhost. The screenshots below come from that build. The [build instructions](../../README.md) include all commands to verify a checkout. No deployment, push, or catalog edit was made.

## What was played

The first customer received a bread roll made from four wheat portions. Two matching portions produced flour, two portions of flour made dough, and the oven baked it in eight seconds. Serving straight from the oven paid four coins once. The next guest wanted cheese toast.

| Desktop order ready to serve | Phone after payment | Next recipe |
| --- | --- | --- |
| [![Order ready](bakery.png)](bakery.png) | [![Four coins](toast.png)](toast.png) | [![Cheese toast instructions](instructions.png)](instructions.png) |

These are browser screenshots, including the phone layout at 390 × 844 CSS pixels. Additional views checked included 320 × 568, 360 × 740, 844 × 390, 768 × 960, 1024 × 768 and 1366 × 768. The browser suite tests a held pointer drag followed by taps, a cancelled drag, keyboard merging, undo, swapping source varieties, storage, the compact final order, and switching languages. An additional Chromium touch emulation with a 420 ms hold and a 12-step drag moved wheat from B1 to A2 and produced flour there.

## Verification

| Check | Result |
| --- | --- |
| Rust stable 1.101.0 | 18 native tests passed. Formatting and strict Clippy passed for native and WebAssembly. |
| Bun 1.4.5, TypeScript 7.1.2 | 25 tests passed. Type checking, SPDX checks, frozen installation and optimized build passed. Bun and Cargo reported no pending dependency upgrades. |
| Playwright 1.66.1 | Chromium 161.0.8219.4 and WebKit 27.2 on macOS 27.3.1 ARM64. All 36 browser scenarios passed in local automated sessions. |
| Complete offline campaign | [Campaign test](../../tests/campaign.spec.ts) changes game state through the visible controls. One local rules instance decides which buttons to press. The test pauses the browser clock, advances it for cooldowns and cooking, disconnects after the worker takes control and reloads at restaurant transitions. It checks all 15 purchases, three final orders and the first medal in endless mode, including a final offline reload. |
| Recipe coverage | [Wasm guide tests](../../tests/guide.test.ts) reach the end of the campaign, fill 21 recipe entries and exercise the collection goals. Instant inputs gave four coins after eight simulated seconds and eleven after 26. |
| Resilience | The browser tests cover a stale tab, a failed write, retaining an unreadable snapshot during recovery, offline reopening, an interrupted first installation, rejecting a corrupt download and updating one of two installed games in isolation. Update tests use local test releases. |

## Performance samples

Playwright ran on the development Mac. On one fresh local page per engine, the board selector was present after approximately 50 ms in Chromium and 87 ms in WebKit. Later test snapshots covered the café finale and endless mode. Short samples of animation frames after a merge in the three views gave 90th-percentile intervals around 17–18 ms. A separate Chromium sample on a completed save at 1024 × 768 gave a 95th-percentile interval of 16.7 ms over 90 frames. JavaScript heap usage after forced collection was about 2.39, 2.53 and 2.53 MB after 3, 12 and 21 room switches respectively. These are local samples and exclude GPU memory.

## Remaining checks

Real iOS Safari and Android Chrome on hardware, installed home-screen behavior on those devices, sustained mobile performance, and independent play sessions with children remain unverified. The proposed two-to-three-minute visit and first-guest learning target require human testing. The automated campaign uses an accelerated clock. The local Git commits must be published before the in-game source links can resolve publicly.

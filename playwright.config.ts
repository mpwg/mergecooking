// SPDX-License-Identifier: AGPL-3.0-or-later
import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: /.*\.spec\.ts/,
  timeout: 50000,
  expect: { timeout: 4500 },
  workers: 3,
  use: {
    baseURL: "http://localhost:4173/mergekitchen/",
    locale: "de-AT",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
  webServer: {
    command: "bun run serve",
    url: "http://localhost:4173/mergekitchen/",
    reuseExistingServer: true,
  },
});

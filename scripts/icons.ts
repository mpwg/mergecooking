// SPDX-License-Identifier: AGPL-3.0-or-later
import { chromium } from "@playwright/test";
const image = Buffer.from(
  await Bun.file("public/art/soup.webp").arrayBuffer(),
).toString("base64");
const browser = await chromium.launch();
for (const size of [192, 512]) {
  const page = await browser.newPage({
    viewport: { width: size, height: size },
  });
  await page.setContent(
    `<style>body{display:grid;place-items:center;margin:0;height:100vh;background:radial-gradient(circle,#fff6c1 0%, #ffc75e 54%,#ed7335)}i{width:83%;aspect-ratio:1;background:url(data:image/webp;base64,${image}) 66.667% 100%/400% 400%;filter:drop-shadow(0 3vw 2vw #7a261b88)}</style><i></i>`,
  );
  await page.screenshot({ path: "public/icon-" + size + ".png" });
}
await browser.close();

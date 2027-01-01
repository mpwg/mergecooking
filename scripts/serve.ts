// SPDX-License-Identifier: AGPL-3.0-or-later
import { join } from "node:path";
const root = "/mergekitchen/";
const server = Bun.serve({
  hostname: "localhost",
  port: Number(process.env.PORT ?? 4173),
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/" || url.pathname === root.slice(0, -1))
      return Response.redirect(url.origin + root + url.search, 302);
    if (!url.pathname.startsWith(root))
      return new Response("Not found", { status: 404 });
    const path = url.pathname.slice(root.length) || "index.html";
    const f = Bun.file(join("dist", path));
    if (!(await f.exists())) return new Response("Not found", { status: 404 });
    return new Response(f, {
      headers: {
        "Cache-Control": "no-cache",
        "Content-Type": path.endsWith(".webmanifest")
          ? "application/manifest+json"
          : f.type,
      },
    });
  },
});
console.log("Serving " + server.url.href + "mergekitchen/");

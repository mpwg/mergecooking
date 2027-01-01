// SPDX-License-Identifier: AGPL-3.0-or-later
/// <reference lib="webworker" />
declare const __BUILD_ID__: string;
declare const __ASSETS__: Record<string, string>;

const worker = globalThis as unknown as ServiceWorkerGlobalScope;
const base = worker.registration.scope;
const prefix = "mergekitchen:assets:" + new URL(base).pathname + ":";
const version = prefix + __BUILD_ID__;
const entry = new URL("index.html", base).href;
const files = new Map<string, Request>();
for (const [path, hash] of Object.entries(__ASSETS__)) {
  const url = new URL(path, base).href;
  if (!url.startsWith(base) || !/^[0-9a-f]{64}$/.test(hash)) {
    throw new Error("Invalid offline manifest");
  }
  const bytes = hash.match(/../g)!.map((byte) => parseInt(byte, 16));
  files.set(
    url,
    new Request(url, {
      cache: "no-store",
      redirect: "error",
      integrity: "sha256-" + btoa(String.fromCharCode(...bytes)),
    }),
  );
}

async function install() {
  if (!files.has(entry)) throw new Error("Missing offline entry point");
  const cache = await caches.open(version);
  try {
    // addAll is atomic. The browser verifies the integrity of each response.
    await cache.addAll([...files.values()]);
  } catch (error) {
    await caches.delete(version);
    throw error;
  }
}

async function complete() {
  const cache = await caches.open(version);
  const local = new Set((await cache.keys()).map((request) => request.url));
  const missing = [...files.values()].filter(
    (request) => !local.has(request.url),
  );
  if (missing.length === 0) return true;
  return cache.addAll(missing).then(
    () => true,
    () => false,
  );
}

worker.addEventListener("install", (event) => event.waitUntil(install()));
worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      if (!(await complete())) return;
      await worker.clients.claim();
      // Keep the preceding release until clients have reloaded.
      const older = (await caches.keys()).filter(
        (name) => name.startsWith(prefix) && name !== version,
      );
      for (const key of older.slice(0, -1)) await caches.delete(key);
    })(),
  );
});

worker.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const url = new URL(event.request.url);
  url.search = "";
  const asset = files.get(url.href === base ? entry : url.href);
  if (!asset) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(version);
      return (await cache.match(asset)) ?? fetch(asset);
    })(),
  );
});

worker.addEventListener("message", (event) => {
  if (event.data === "mergekitchen:status") {
    event.waitUntil(
      complete().then((ready) => event.ports[0]?.postMessage(ready)),
    );
  }
});

function canUpdate(tab: WindowClient): Promise<boolean> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    const done = (ready: boolean) => {
      clearTimeout(timer);
      channel.port1.close();
      resolve(ready);
    };
    // A suspended or unresponsive tab is not permission to discard a save.
    const timer = setTimeout(() => done(false), 1500);
    channel.port1.onmessage = ({ data }) => done(data === true);
    tab.postMessage("mergekitchen:can-update", [channel.port2]);
  });
}

async function vote() {
  const tabs = await worker.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  const votes = await Promise.all(
    tabs.filter((tab) => tab.url.startsWith(base)).map(canUpdate),
  );
  if (votes.every(Boolean)) await worker.skipWaiting();
}

let voting: Promise<void> | undefined;
worker.addEventListener("message", (event) => {
  if (event.data === "mergekitchen:try-update" && worker.registration.waiting) {
    voting ??= vote().finally(() => {
      voting = undefined;
    });
    event.waitUntil(voting);
  }
});

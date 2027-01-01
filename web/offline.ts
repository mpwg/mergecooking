// SPDX-License-Identifier: AGPL-3.0-or-later
export function startOffline(
  safe: () => boolean,
  report: (ready: boolean) => void,
): void {
  report(false);
  if (!("serviceWorker" in navigator)) return;
  const workers = navigator.serviceWorker;
  const scope = new URL("/mergekitchen/", location.origin).href;
  const script = scope + "sw.js";
  let current = workers.controller;
  let registration: ServiceWorkerRegistration | undefined;
  let checking = false;
  let switching = false;
  let reloading = false;
  let timer: number | undefined;

  function status() {
    const active = workers.controller;
    if (active?.scriptURL !== script) return;
    const channel = new MessageChannel();
    channel.port1.onmessage = ({ data }) => {
      channel.port1.close();
      if (active === workers.controller) report(data === true);
    };
    active.postMessage("mergekitchen:status", [channel.port2]);
  }

  // Check again at the actual reload in case an input began after voting.
  function advance() {
    clearTimeout(timer);
    if (reloading) return;
    if (switching) {
      if (safe()) {
        reloading = true;
        location.reload();
        return;
      }
    } else if (registration?.waiting) {
      registration.waiting.postMessage("mergekitchen:try-update");
    } else return;
    timer = window.setTimeout(advance, 1000);
  }

  workers.addEventListener("message", (event) => {
    if (
      event.origin === location.origin &&
      event.data === "mergekitchen:can-update"
    ) {
      event.ports[0]?.postMessage(safe());
    }
  });
  workers.addEventListener("controllerchange", () => {
    const next = workers.controller;
    if (next?.scriptURL !== script) return;
    if (current?.scriptURL === script && next !== current) switching = true;
    current = next;
    status();
    advance();
  });

  function watch() {
    registration?.installing?.addEventListener("statechange", advance);
    advance();
  }

  async function check() {
    if (checking) return;
    checking = true;
    try {
      status();
      // After a failed first install the browser removes the registration.
      // Calling update on its stale handle would fail on every retry.
      if (
        !registration?.active &&
        !registration?.installing &&
        !registration?.waiting
      ) {
        registration = await workers.register(script, {
          scope,
          updateViaCache: "none",
        });
        registration.addEventListener("updatefound", watch);
        watch();
      } else {
        await registration.update();
      }
    } catch {
      // The old release can still serve the game without a network.
    } finally {
      checking = false;
      advance();
    }
  }

  window.addEventListener("online", check);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void check();
  });
  window.setInterval(check, 5 * 60_000);
  void check();
}

// SPDX-License-Identifier: AGPL-3.0-or-later
import { loadEngine, type Action, type State, type Engine } from "./engine";
import { GameStore, SaveError } from "./store";
import { startOffline } from "./offline";
import {
  tr as t,
  nameOf as n,
  de,
  language,
  art,
  backgrounds,
  rooms,
  ingredients,
  setting,
  remember,
  clock,
} from "./content";
import { layout, btn, slot, stageOf, scene } from "./view";
import * as panels from "./panels";
import { nextStep } from "./guide";

const game = document.querySelector<HTMLElement>("#game")!;
const world = document.querySelector<HTMLElement>("#scene")!;
const modal = document.querySelector<HTMLDialogElement>("#dialog")!;
const notice = document.querySelector<HTMLElement>("#notice")!;
let engine: Engine,
  store: GameStore<State>,
  s: State,
  unsaved: State | null = null;
let busy = false,
  frozen = false,
  offline = false,
  selected: number | null = null,
  room = 0,
  focused = 1,
  tips = setting("tips") !== "off",
  volume = Number(setting("volume") ?? 35);
let timeout: ReturnType<typeof setTimeout>,
  panel = "",
  lastFocus = "",
  audio: AudioContext | undefined;
let drag: {
  id: number;
  x: number;
  y: number;
  from: number;
  ghost?: HTMLElement;
} | null = null;
const sound = (hz: number) => {
  if (!audio || volume === 0) return;
  const o = audio.createOscillator(),
    g = audio.createGain(),
    now = audio.currentTime;
  o.type = "sine";
  o.frequency.setValueAtTime(hz, now);
  o.frequency.exponentialRampToValueAtTime(hz * 1.6, now + 0.085);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(volume * 0.0015, now + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.17);
  o.connect(g);
  g.connect(audio.destination);
  o.start();
  o.stop(now + 0.18);
};
function toast(text: string) {
  (modal.open ? modal : document.body).append(notice);
  notice.textContent = text;
  notice.classList.add("show");
  clearTimeout(timeout);
  timeout = setTimeout(() => notice.classList.remove("show"), 2200);
}
function targetSet() {
  const options = new Set<number>();
  if (selected !== null)
    for (const [i, id] of [...s.board, ...s.storage].entries()) {
      if (
        id &&
        selected !== i &&
        !engine.apply(s, { type: "move", from: selected, to: i }, s.now).error
      )
        options.add(i);
    }
  return options;
}
function activeOrder() {
  return s.orders.find((o) => o.id === focused) ?? s.orders[0];
}
function identifier(el: Element | null) {
  if (!(el instanceof HTMLElement)) return "";
  if (el.dataset.slot) return '[data-slot="' + el.dataset.slot + '"]';
  if (el.dataset.act) return '[data-act="' + el.dataset.act + '"]';
  return "";
}
function render() {
  document.documentElement.lang = de ? "de" : "en";
  const key = identifier(document.activeElement);
  const o = activeOrder();
  focused = o.id;
  const step =
    o.final && s.pending.length
      ? { type: "claim" as const, item: s.pending[0] }
      : nextStep(s, o.items);
  const back = "url(art/" + backgrounds[room] + ".webp)";
  if (!world.dataset.room || world.dataset.room !== back) {
    world.style.backgroundImage = back;
    world.dataset.room = back;
  }
  const decor = scene(s, room);
  if (world.innerHTML !== decor) world.innerHTML = decor;
  game.innerHTML = layout(s, room, focused, selected, step, targetSet(), tips);
  if (key && !modal.open)
    game.querySelector<HTMLElement>(key)?.focus({ preventScroll: true });
}
function close() {
  document.body.append(notice);
  if (modal.open) modal.close();
  panel = "";
  if (lastFocus)
    game.querySelector<HTMLElement>(lastFocus)?.focus({ preventScroll: true });
  lastFocus = "";
}
function show(html: string, id: string) {
  const key = identifier(document.activeElement);
  if (!modal.open) lastFocus = key;
  const prev = panel === id && modal.open ? modal.scrollTop : 0;
  panel = id;
  modal.innerHTML = html;
  modal.setAttribute("aria-labelledby", "modalTitle");
  if (!modal.open) modal.showModal();
  else
    (
      (key && modal.querySelector<HTMLElement>(key)) ||
      modal.querySelector<HTMLElement>("button")
    )?.focus({ preventScroll: true });
  modal.scrollTop = prev;
}
function message(code: string) {
  const messages: Record<string, string> = {
    full: t(
      "Kein Platz. Verbinde ein Paar oder nutze das Lager.",
      "No room. Merge a pair or use storage.",
    ),
    empty: t("Die Quelle lädt nach.", "This source is recharging."),
    busy: t("Das Gerät arbeitet noch.", "This appliance is busy."),
    locked: t("Das ist noch nicht verfügbar.", "Not available yet."),
    funds: t("Dafür fehlen noch Münzen.", "Earn more coins first."),
    notReady: t("Noch nicht fertig.", "Not ready yet."),
    order: t("Bitte prüfe die Bestellung.", "Check the order."),
    incompatible: t("Wähle ein passendes Ziel.", "Choose a matching target."),
  };
  return (
    messages[code] ??
    t("Dieser Zug ist nicht möglich.", "That move is unavailable.")
  );
}
function blocked(error: unknown) {
  frozen = true;
  const recover = error instanceof SaveError && error.hasBackup;
  const corrupted = error instanceof SaveError && error.code === "damaged";
  show(
    '<div class="dcontent"><h2 id="modalTitle">' +
      t("Spielstand", "Saved game") +
      "</h2><p>" +
      (corrupted
        ? t(
            "Der Spielstand ist nicht lesbar. Das Original bleibt erhalten.",
            "This save cannot be read. The original is preserved.",
          )
        : t(
            "Speichern nicht möglich. Prüfe den freien Speicher und versuche es erneut.",
            "Storage unavailable. Check your free space and retry.",
          )) +
      "</p>" +
      btn(
        recover ? "recover" : "retry",
        recover
          ? t("Sicherung laden", "Restore backup")
          : t("Erneut versuchen", "Retry"),
        "cta teal",
      ) +
      "</div>",
    "blocked",
  );
}
async function commit(next: State) {
  try {
    await store.save(next);
    s = next;
    unsaved = null;
    return true;
  } catch (e) {
    if (e instanceof SaveError && e.code === "stale") {
      unsaved = null;
      try {
        const current = await store.load();
        if (!current) throw new SaveError("damaged");
        s = current;
        room = stageOf(s);
        selected = null;
        close();
        render();
        toast(
          t(
            "Spielstand aus anderem Fenster geladen.",
            "Progress loaded from another tab.",
          ),
        );
      } catch (error) {
        blocked(error);
      }
    } else {
      unsaved = next;
      blocked(e);
    }
    return false;
  }
}
async function apply(action: Action) {
  const old = s;
  const result = engine.apply(old, action);
  if (result.error) {
    toast(message(result.error));
    return false;
  }
  if (action.type === "tick") {
    s = result.state;
  } else if (!(await commit(result.state))) return false;
  if (action.type !== "tick") {
    selected = null;
    if (s.stage !== old.stage) {
      room = stageOf(s);
      focused = s.orders[0].id;
    }
    if (action.type === "serve") {
      sound(760);
      toast(
        s.stage !== old.stage
          ? n(rooms[s.stage - 1]) + t(" eröffnet!", " unlocked!")
          : "+" + (s.coins - old.coins) + t(" Münzen", " coins"),
      );
    } else if (action.type === "upgrade") {
      sound(690);
      toast(n(rooms[room]) + " · " + s.levels[room] * 20 + " %");
    } else if (action.type !== "tutorial")
      sound(action.type === "move" ? 495 : 330);
  }
  render();
  if (
    action.type === "move" ||
    action.type === "produce" ||
    action.type === "collect"
  ) {
    s.board.forEach((v, i) => {
      if (v && v !== old.board[i])
        game
          .querySelector('[data-slot="' + i + '"] > .art')
          ?.classList.add("pop");
    });
  }
  return true;
}
function openDevice(id: string) {
  show(panels.device(s, id, engine), "device:" + id);
}
async function choose(i: number) {
  const item = slot(s, i);
  if (selected !== null) {
    if (selected === i) {
      selected = null;
      render();
      return;
    }
    if (item && s.sources[item]) {
      toast(
        t(
          "Wähle die zweite Zutat oder tippe erneut auf die erste.",
          "Select the second ingredient or tap the first again.",
        ),
      );
      return;
    }
    if (await apply({ type: "move", from: selected, to: i })) {
      close();
      if (item && s.devices[item]) openDevice(item);
    }
    return;
  }
  if (!item) return;
  if (s.sources[item]) {
    await apply({ type: "produce", source: item });
    return;
  }
  if (s.devices[item]) {
    openDevice(item);
    return;
  }
  if (modal.open) close();
  selected = i;
  render();
}
async function command(act: string) {
  const [a, x, y] = act.split(":");
  if (a === "retry" || a === "recover") {
    try {
      if (a === "recover") s = await store.recover();
      else if (unsaved) {
        if (!(await commit(unsaved))) return;
      } else {
        location.reload();
        return;
      }
      frozen = false;
      close();
      room = stageOf(s);
      selected = null;
      render();
      connect();
    } catch (e) {
      blocked(e);
    }
    return;
  }
  if (frozen) return;
  switch (a) {
    case "close":
      close();
      break;
    case "cancel":
      selected = null;
      render();
      break;
    case "switch": {
      if (selected !== null) return;
      const item = ingredients
        .find((v) => v[0] === x)![2]
        .find((i) => i !== s.sources[x].item)!;
      if (await apply({ type: "configure", source: x, item })) toast(n(item));
      break;
    }
    case "settings":
      show(panels.settings(offline, tips, volume), act);
      break;
    case "de":
    case "en":
      language(a === "de");
      render();
      show(panels.settings(offline, tips, volume), "settings");
      break;
    case "screen":
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
      show(panels.settings(offline, tips, volume), "settings");
      break;
    case "tips":
      tips = !tips;
      remember("tips", tips ? "on" : "off");
      render();
      show(panels.settings(offline, tips, volume), "settings");
      break;
    case "help":
      show(panels.help(), act);
      break;
    case "hint": {
      if (!tips) {
        tips = true;
        remember("tips", "on");
        render();
        break;
      }
      await command("order:" + focused);
      break;
    }
    case "book":
      show(panels.book(s), act);
      break;
    case "inspect":
    case "recipe":
    case "explain":
      show(
        panels.detail(
          s,
          [x],
          undefined,
          a === "recipe" ? "book" : y ? "device:" + y : "",
        ),
        act,
      );
      break;
    case "storage":
      show(panels.storage(s, selected), act);
      break;
    case "device":
      openDevice(x);
      break;
    case "reserve":
      if (await apply({ type: "reserve", item: s.reserved === x ? null : x })) {
        close();
        toast(
          s.reserved
            ? t("Vorgemerkt", "Next request") + " · " + n(x)
            : t("Vormerkung entfernt", "Request cleared"),
        );
      }
      break;
    case "claim":
      if (await apply({ type: "claim", item: x })) close();
      break;
    case "order": {
      const o = s.orders.find((v) => v.id === Number(x));
      if (!o) return;
      focused = o.id;
      selected = null;
      render();
      show(panels.detail(s, o.items, o.id), act);
      break;
    }
    case "follow": {
      close();
      const o = activeOrder(),
        step = nextStep(s, o.items);
      if (
        (o.final && s.pending.length) ||
        step?.type === "claim" ||
        step?.type === "space" ||
        (step?.type === "move" && step.from >= 48)
      )
        await command("storage");
      else if (step && "device" in step) openDevice(step.device);
      else if (step?.type === "configure")
        await command("switch:" + step.source);
      else {
        tips = true;
        render();
      }
      break;
    }
    case "serve": {
      const stage = s.stage;
      if (await apply({ type: "serve", id: Number(x) })) {
        close();
        if (s.stage !== stage) await command("shop");
      }
      break;
    }
    case "unload":
      if (
        await apply({
          type: "unload",
          device: x,
          index: Number(y),
          to: act.split(":")[3] ? Number(act.split(":")[3]) : undefined,
        })
      )
        close();
      break;
    case "cook":
      if (
        !s.tutorials.includes(x) &&
        !(await apply({ type: "tutorial", device: x }))
      )
        return;
      if (await apply({ type: "cook", device: x, recipe: y })) close();
      break;
    case "collect":
      if (
        await apply({
          type: "collect",
          device: x,
          to: y ? Number(y) : undefined,
        })
      ) {
        close();
        if (y && s.devices[s.board[Number(y)]!])
          openDevice(s.board[Number(y)]!);
      }
      break;
    case "discard":
      if (selected !== null)
        show(
          panels.frame(
            t("Entfernen?", "Remove?"),
            "<p>" +
              n(slot(s, selected)!) +
              t(
                " entfernen? Du kannst das bis zum nächsten Zug rückgängig machen.",
                " will be removed. You can undo this until the next move.",
              ) +
              "</p>" +
              btn("remove", t("Entfernen", "Remove"), "cta gold"),
          ),
          "discard",
        );
      break;
    case "remove":
      if (
        selected !== null &&
        (await apply({ type: "discard", slot: selected }))
      )
        close();
      break;
    case "undo":
      await apply({ type: "undo" });
      break;
    case "shop":
      show(panels.shop(s, room), act);
      break;
    case "room":
      if (Number(x) > stageOf(s)) {
        toast(message("locked"));
        return;
      }
      room = Number(x);
      render();
      show(panels.shop(s, room), "shop");
      break;
    case "buy":
      if (
        await apply({ type: "upgrade", stage: Number(x) + 1, level: Number(y) })
      )
        show(panels.shop(s, room), "shop");
      break;
    case "decorate":
      if (
        await apply({
          type: "decorate",
          stage: room + 1,
          enabled: !s.decorated[room],
        })
      )
        show(panels.shop(s, room), "shop");
      break;
  }
}

async function run(work: () => Promise<unknown>) {
  if (busy) return;
  busy = true;
  try {
    await work();
  } catch (e) {
    console.error(e);
    toast(t("Aktion fehlgeschlagen.", "Action failed."));
  } finally {
    busy = false;
  }
}
function endDrag() {
  drag?.ghost?.remove();
  drag = null;
  document
    .querySelectorAll(".over,.dragging")
    .forEach((el) => el.classList.remove("over", "dragging"));
}
let suppressUntil = 0;
document.addEventListener("pointerdown", (e) => {
  if (!e.isPrimary) {
    endDrag();
    suppressUntil = performance.now() + 400;
    return;
  }
  // Suppress only the synthetic click from the last drag, never a new tap.
  suppressUntil = 0;
  if (busy || !s || e.button !== 0 || frozen) return;
  if (volume > 0 && window.AudioContext) {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  }
  const button = (e.target as Element).closest<HTMLElement>("[data-slot]");
  if (!button || modal.open) return;
  const i = Number(button.dataset.slot),
    id = slot(s, i);
  if (id && !s.devices[id] && !s.sources[id])
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, from: i };
});
document.addEventListener("pointermove", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
    selected = drag.from;
    render();
    const tile = game.querySelector<HTMLElement>(
      '[data-slot="' + drag.from + '"]',
    )!;
    tile.setPointerCapture(e.pointerId);
    tile.classList.add("dragging");
    const ghost = tile.firstElementChild!.cloneNode(true) as HTMLElement;
    ghost.classList.add("ghost");
    ghost.style.width = tile.clientWidth + "px";
    drag.ghost = ghost;
    document.body.append(ghost);
  }
  drag.ghost.style.left = e.clientX + "px";
  drag.ghost.style.top = e.clientY + "px";
  document.querySelector(".over")?.classList.remove("over");
  document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest("[data-slot]")
    ?.classList.add("over");
});
document.addEventListener("pointerup", (e) => {
  if (!drag || e.pointerId !== drag.id) return;
  const pointer = drag;
  endDrag();
  if (!pointer.ghost) return;
  suppressUntil = performance.now() + 110;
  const to = document
    .elementFromPoint(e.clientX, e.clientY)
    ?.closest<HTMLElement>("[data-slot]");
  if (to) void run(() => choose(Number(to.dataset.slot)));
  else {
    selected = null;
    render();
  }
});
function abandon() {
  if (drag?.ghost) {
    selected = null;
    render();
  }
  endDrag();
}
for (const event of ["pointercancel", "blur", "resize"])
  window.addEventListener(event, abandon);
document.addEventListener("click", (event) => {
  if (event.detail && performance.now() < suppressUntil) return;
  const target = event.target as HTMLElement;
  if (target === modal && !frozen) {
    const r = modal.getBoundingClientRect();
    if (
      event.clientX < r.left ||
      event.clientX > r.right ||
      event.clientY < r.top ||
      event.clientY > r.bottom
    )
      close();
  }
  const b = target.closest<HTMLElement>("button");
  if (!b) return;
  if (b.dataset.slot && !frozen) void run(() => choose(Number(b.dataset.slot)));
  else if (b.dataset.act) void run(() => command(b.dataset.act!));
});
modal.addEventListener("cancel", (e) => {
  e.preventDefault();
  if (!frozen) close();
});
modal.addEventListener("input", (e) => {
  volume = Number((e.target as HTMLInputElement).value);
  remember("volume", String(volume));
  sound(480);
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !modal.open) {
    abandon();
    selected = null;
    render();
    return;
  }
  const el = e.target as HTMLElement;
  if (!el.dataset.slot) return;
  const i = Number(el.dataset.slot),
    w = i < 48 ? 6 : 4,
    delta: Record<string, number> = {
      ArrowLeft: -1,
      ArrowRight: 1,
      ArrowUp: -w,
      ArrowDown: w,
    };
  if (delta[e.key]) {
    e.preventDefault();
    document
      .querySelector<HTMLElement>('[data-slot="' + (i + delta[e.key]) + '"]')
      ?.focus();
  }
});
function tick() {
  if (!s || busy || frozen || drag) return;
  const now = Date.now();
  document.querySelectorAll<HTMLElement>("[data-until]").forEach((x) => {
    x.textContent = clock(Number(x.dataset.until));
  });
  const done = Object.values(s.devices).some(
    (v) => !v.ready && v.readyAt && v.readyAt <= now,
  );
  if (
    done ||
    Object.values(s.sources).some((src) => src.nextAt && src.nextAt <= now)
  ) {
    void run(async () => {
      await apply({ type: "tick" });
      if (done) {
        sound(620);
        if (modal.open && panel.startsWith("device:"))
          openDevice(panel.split(":")[1]);
      }
      if (modal.open && panel.startsWith("order:")) await command(panel);
    });
  }
}
let connected = false;
function connect() {
  if (connected) return;
  connected = true;
  startOffline(
    () => !busy && !drag && !unsaved && !frozen,
    (ready) => {
      offline = ready;
      if (panel === "settings" && modal.open)
        show(panels.settings(offline, tips, volume), "settings");
    },
  );
  setInterval(tick, 250);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
}
async function start() {
  try {
    engine = await loadEngine();
    store = new GameStore(engine.valid);
    const saved = await store.load();
    if (saved) s = engine.apply(saved, { type: "tick" }).state;
    else if (!(await commit(engine.newGame()))) return;
    room = stageOf(s);
    render();
    connect();
  } catch (e) {
    console.error(e);
    blocked(e);
  }
}
void start();

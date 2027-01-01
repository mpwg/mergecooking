// SPDX-License-Identifier: AGPL-3.0-or-later
import type { State, Order } from "./engine";
import {
  art,
  icon,
  nameOf as n,
  tr as t,
  rooms,
  prices,
  upgrades,
  ingredients,
  titleOf,
  clock,
  recipes,
} from "./content";
import { satisfied, type Step } from "./guide";
declare const __COMMIT__: string;
declare const __VERSION__: string;
const repo = "https://github.com/mpwg/mergecooking";
export const version = (full = false) =>
  `<span>Version ${__VERSION__} · <a target="_blank" rel="noopener" href="${repo}/commit/${__COMMIT__}">${__COMMIT__.slice(0, 12)}</a> · <a target="_blank" rel="noopener" href="${repo}${full ? "/tree/" + __COMMIT__ : ""}">${full ? t("Quellcode", "Source code") + " (AGPL-3.0-or-later)" : "Repository"}</a></span>`;
export const btn = (act: string, label: string, cls = "", a11y = "") =>
  `<button type="button" class="${cls}" data-act="${act}"${a11y ? ' aria-label="' + a11y + '" title="' + a11y + '"' : ""}>${label}</button>`;
export const guest = (i: number) =>
  `<span class="portrait face${i}" aria-hidden="true"></span>`;
export const cash = (v: string | number) =>
  `<span class="money">${art("Münze")}${v}</span>`;
export const stageOf = (s: State) => Math.min(s.stage, 3) - 1;
export const slot = (s: State, i: number) =>
  i < 48 ? s.board[i] : s.storage[i - 48];
export const timer = (ts: number) =>
  `<time data-until="${ts}">${clock(ts)}</time>`;
export function nextText(s: State, step: Step | null): string {
  if (!step)
    return t(
      "Alles fertig! Serviere die Bestellung.",
      "All done! Serve the order.",
    );
  switch (step.type) {
    case "produce": {
      const tips: Record<string, string> = {
        Ähre: "Tippe auf den Kornkorb für eine Ähre.",
        Apfel: "Hol einen Apfel aus der Obstkiste.",
        Erdbeere: "Hol eine Erdbeere aus der Obstkiste.",
        Milch: "Tippe auf die Milchkanne für Milch.",
        Tomate: "Hol eine Tomate aus dem Gemüsekorb.",
        Karotte: "Hol eine Karotte aus dem Gemüsekorb.",
      };
      return t(
        tips[step.item],
        "Tap the " +
          n(step.source).toLowerCase() +
          " for " +
          n(step.item).toLowerCase() +
          ".",
      );
    }
    case "configure":
      return t("Wechsle die Sorte zu ", "Switch to ") + n(step.item) + ".";
    case "move": {
      const id = slot(s, step.from)!,
        target = slot(s, step.to);
      if (step.from >= 48)
        return (
          t("Öffne das Lager und wähle ", "Open storage and select ") +
          n(id) +
          "."
        );
      if (step.to >= 48)
        return t(
          "Lege die Zutat ins Lager.",
          "Move the ingredient into storage.",
        );
      if (target === id)
        return (
          t(
            "Verbinde zwei gleiche Zutaten.",
            "Merge two matching ingredients.",
          ) +
          " " +
          n(id) +
          " + " +
          n(id)
        );
      if (target)
        return (
          t("Lege die Zutat ins Gerät.", "Add the ingredient.") +
          " " +
          n(id) +
          " → " +
          n(target)
        );
      return t(
        "Verschiebe die Zutat auf ein freies Feld.",
        "Move the ingredient to an empty tile.",
      );
    }
    case "cook":
      return (
        n(step.device) +
        t(" starten für ", " · Start cooking ") +
        n(step.recipe) +
        "."
      );
    case "unload":
      return (
        n(step.device) +
        t(" öffnen und Zutat herausnehmen.", " · Remove the ingredient.")
      );
    case "collect":
      return (
        n(step.device) +
        t(" öffnen und ", " · ") +
        (slot(s, step.to) === step.device
          ? t("weiterkochen.", "Continue cooking.")
          : t("Gericht abholen.", "Collect your dish."))
      );
    case "wait":
      return (
        n(step.unit) +
        t(" ist gleich bereit.", " is almost ready.") +
        " " +
        timer(step.until)
      );
    case "claim":
      return (
        n(step.item) + t(" steht zur Abholung bereit.", " is ready to place.")
      );
    case "space":
      return t(
        "Schaffe Platz im Lager oder auf dem Brett.",
        "Make space in storage or on the board.",
      );
    case "locked":
      return t("Eröffne das nächste Lokal.", "Open the next restaurant.");
  }
}
function order(s: State, o: Order, active: boolean) {
  const done = satisfied(s, o.items);
  const ready = done.every(Boolean) && !(o.final && s.pending.length);
  const label = titleOf(o.items);
  const show = o.final ? t("Finale", "Finale") : t("Bestellung", "Order");
  return `<article class="ticket ${active ? "chosen" : ""} ${ready ? "finished" : ""} ${o.final ? "final" : ""}">
 ${guest(((o.id + 1) % 3) + 1)}
 <div class="paper"><div class="ribbon">${show}</div>
 <button class="wish" data-act="order:${o.id}" aria-label="${show} · ${label}">
 <span class="dish">${o.items.map((id, i) => "<span>" + art(id) + (done[i] ? "<em>" + icon("Check", 14) + "</em>" : "") + "</span>").join("")}</span>
 <b>${label}</b>${cash("+" + o.reward)}
 </button>
 ${ready ? `<button class="green cta" data-act="serve:${o.id}" data-serve="${o.id}">${icon("Check", 18)}${t("Servieren", "Serve")}</button>` : btn("order:" + o.id, icon("BookOpen", 18) + t("Rezept", "Recipe"), "teal cta")}
 </div></article>`;
}
export function equipment(s: State, id: string) {
  const src = s.sources[id];
  if (src)
    return (
      art(id) +
      `<span class="charges">${src.charges}</span>` +
      (src.charges ? "" : `<span class="rest">${timer(src.nextAt!)}</span>`)
    );
  const d = s.devices[id];
  if (!d) return art(id);
  return (
    art(id) +
    (d.recipe
      ? `<span class="result">${art(d.recipe)}</span><span class="rest ${d.ready ? "complete" : ""}">${d.ready ? icon("Check", 17) : timer(d.readyAt!)}</span>`
      : d.inputs.length
        ? `<span class="loaded">${d.inputs.map((x) => art(x)).join("")}</span>`
        : "")
  );
}
export function cell(
  s: State,
  idx: number,
  id: string | null,
  sel: number | null,
  highlight: number,
  targets: Set<number>,
) {
  const src = id && s.sources[id];
  const choices = src && ingredients.find((a) => a[0] === id)?.[2];
  const label =
    (idx >= 48
      ? t("Fach ", "Slot ") + (idx - 47)
      : "ABCDEF"[idx % 6] + (1 + Math.floor(idx / 6))) +
    " · " +
    (id ? n(id) : t("Leer", "Empty")) +
    (src ? " · " + src.charges + "/" + src.capacity + " · " + n(src.item) : "");
  const extra =
    choices && choices.length > 1 && src
      ? btn(
          "switch:" + id,
          art(src.item) + icon("ArrowRightLeft", 11),
          "switch",
          t("Sorte wechseln", "Switch item") + " · " + n(src.item),
        )
      : "";
  return `<div class="tile"><button type="button" class="cell ${id ? "has" : ""} ${sel === idx ? "selected" : ""} ${targets.has(idx) ? "target" : ""} ${highlight === idx ? "hinted" : ""}" data-slot="${idx}" data-item="${id || ""}" aria-label="${label}" aria-pressed="${sel === idx}">${id ? equipment(s, id) : ""}</button>${extra}</div>`;
}
export function chrome(s: State, room: number) {
  const stage = stageOf(s),
    level = s.levels[stage];
  return `<header>
 ${btn("shop", art("Laden") + `<span>${n(rooms[room])}<small>${s.stage === 4 ? n(rooms[3]) : t("Ausbau", "Progress") + " " + level * 20 + " %"}</small></span>` + icon("ChevronDown", 18), "location")}
 <h1>${art("Mütze")}<span>Merge</span>Kitchen</h1>
 <div class="utilities"><span class="balance">${art("Münze")}<b id="coins">${s.coins}</b></span>${btn("help", icon("CircleHelp", 26), "round", t("Hilfe", "Help"))}${btn("settings", icon("Settings", 25), "round", t("Einstellungen", "Settings"))}</div></header>`;
}
export function side(s: State) {
  const k = stageOf(s),
    level = s.levels[k],
    cost = prices[k][level],
    item = upgrades[k * 5 + level],
    can = s.coins >= cost;
  return `<aside class="right">
 <button class="shop paper" data-act="shop">
 <span class="awning"></span>
 ${
   level < 5
     ? `<span class="caption">${t("Nächster Ausbau", "Next upgrade")}</span>${art(item)}<b>${n(item)}</b>
 <span class="meter"><i style="width:${Math.min(100, (s.coins * 100) / cost)}%"></i>${cash(s.coins + " / " + cost)}</span>
 <span class="cta ${can ? "green" : "gold"}">${art("Hammer")}${t("Ausbauen", "Upgrade")}</span>`
     : `${art("Pokal")}<b>${s.stage === 4 ? n(rooms[3]) : t("Finale", "Finale")}</b><span class="cta gold">${t("Ansehen", "View")}</span>`
 }
 </button>
 <nav>${btn("book", art("Rezepte") + n("Rezepte"))}${btn("storage", art("Lager") + n("Lager") + (s.pending.length ? "<em>!</em>" : ""))}${btn("shop", art("Hammer") + t("Ausbau", "Upgrade") + (can ? "<em>!</em>" : ""), "mobile")}${btn("help", icon("CircleHelp", 33) + t("Hilfe", "Help"), "mobile")}</nav>
 </aside>`;
}
export function highlight(s: State, step: Step | null, sel: number | null) {
  if (!step || sel !== null) return -1;
  if (step.type === "move") return step.from;
  if ("source" in step) return s.board.indexOf(step.source);
  if ("device" in step) return s.board.indexOf(step.device);
  return -1;
}
export function scene(s: State, room: number) {
  return `<div class="decor ${s.decorated[room] ? "party" : ""}">${upgrades
    .slice(room * 5, room * 5 + s.levels[room])
    .map((u, i) => art(u, "upgrade u" + i))
    .join("")}</div>`;
}
export function layout(
  s: State,
  room: number,
  focused: number,
  sel: number | null,
  step: Step | null,
  targets: Set<number>,
  tips: boolean,
) {
  const message = sel === null ? nextText(s, step) : n(slot(s, sel)!);
  const mark = tips ? highlight(s, step, sel) : -1;
  const guide =
    sel !== null
      ? `<div class="held">${art(slot(s, sel)!)}<b>${message}</b>${btn("inspect:" + slot(s, sel), icon("Info"), "round", t("Herkunft", "Origin"))}${btn("storage", icon("PackageOpen"), "round", n("Lager"))}${btn("discard", icon("Trash2"), "round", t("Entfernen", "Remove"))}${btn("cancel", icon("X"), "round", t("Abbrechen", "Cancel"))}</div>`
      : btn(
          "hint",
          guest(0) +
            "<span>" +
            (tips ? message : t("Tipp anzeigen", "Show hint")) +
            "</span>" +
            icon("ChevronRight"),
          "tip",
        );
  return (
    chrome(s, room) +
    `<section class="play">
 <div id="orders" class="count${s.orders.length}">${s.orders.map((o) => order(s, o, o.id === focused)).join("")}</div>
 <div class="center">
 <div class="wood"><div id="board" aria-label="${t("Spielfeld", "Board")}">${s.board.map((item, i) => cell(s, i, item, sel, mark, targets)).join("")}</div></div></div>
 <div class="guide">${guide}${s.undo ? btn("undo", icon("RotateCcw") + t("Zurück", "Undo"), "undo") : ""}</div>
 ${side(s)}
 </section>
 <footer><a class="all" href="https://games.gehri.xyz/">${icon("Grid2x2", 16)}${t("Alle Spiele", "All games")}</a>${version()}</footer>`
  );
}
export function fits(id: string, parts: string[]) {
  const available = parts.slice();
  const i = available.indexOf(id);
  if (i < 0) return null;
  available.splice(i, 1);
  return available;
}
export function possible(s: State, device: string) {
  return recipes
    .filter((r) => r.device === device && r.stage <= s.stage)
    .flatMap((r) => {
      let rest: string[] | null = r.parts;
      for (const x of s.devices[device].inputs) rest = rest && fits(x, rest);
      return rest ? [{ ...r, rest }] : [];
    })
    .sort((a, b) => a.rest.length - b.rest.length);
}

// SPDX-License-Identifier: AGPL-3.0-or-later
import type { State, Order } from "./engine";
import {
  art,
  icon,
  nameOf as n,
  labelOf,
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
  `<span>Version ${__VERSION__} · <a target="_blank" rel="noopener" href="${repo}/commit/${__COMMIT__}">${__COMMIT__.slice(0, 12)}</a> · <a target="_blank" rel="noopener" href="${repo}${full ? "/tree/" + __COMMIT__ : ""}">${full ? t("sourceCode") + " (AGPL-3.0-or-later)" : "Repository"}</a></span>`;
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
  if (!step) return t("readyToServe");
  switch (step.type) {
    case "produce": {
      const hints: Record<string, string> = {
        Ähre: t("wheat"),
        Apfel: t("apple"),
        Erdbeere: t("berry"),
        Milch: t("milk"),
        Tomate: t("tomato"),
        Karotte: t("carrot"),
      };
      return hints[step.item];
    }
    case "configure":
      return t("switchTo", { item: n(step.item) });
    case "move": {
      const id = slot(s, step.from)!,
        target = slot(s, step.to);
      if (step.from >= 48) return t("pickStored", { item: n(id) });
      if (step.to >= 48) return t("storeIngredient");
      if (target === id) return t("mergePair") + " " + n(id) + " + " + n(id);
      if (target) return t("addIngredient") + " " + n(id) + " → " + n(target);
      return t("moveIngredient");
    }
    case "cook":
      return t("startCooking", {
        device: n(step.device),
        item: n(step.recipe),
      });
    case "unload":
      return t("removeIngredient", { device: n(step.device) });
    case "collect":
      return slot(s, step.to) === step.device
        ? t("continueCooking", { device: n(step.device) })
        : t("collectDish");
    case "wait":
      return t("almostReady", { unit: n(step.unit) }) + " " + timer(step.until);
    case "claim":
      return t("readyToPlace", { unit: n(step.item) });
    case "space":
      return t("makeSpace");
    case "locked":
      return t("openNext");
  }
}
function order(s: State, o: Order, active: boolean) {
  const done = satisfied(s, o.items);
  const ready = done.every(Boolean) && !(o.final && s.pending.length);
  const label = titleOf(o.items);
  const show = o.final ? t("finale") : t("order");
  return `<article class="ticket ${active ? "chosen" : ""} ${ready ? "finished" : ""} ${o.final ? "final" : ""}">
 ${guest(((o.id + 1) % 3) + 1)}
 <div class="paper"><div class="ribbon">${show}</div>
 <button class="wish" data-act="order:${o.id}" aria-label="${show} · ${label}">
 <span class="dish">${o.items.map((id, i) => "<span>" + art(id) + (done[i] ? "<em>" + icon("Check", 14) + "</em>" : "") + "</span>").join("")}</span>
 <b>${o.items.map(labelOf).join(" + ")}</b>${cash("+" + o.reward)}
 </button>
 ${ready ? `<button class="green cta" data-act="serve:${o.id}" data-serve="${o.id}">${icon("Check", 18)}${t("serve")}</button>` : btn("order:" + o.id, icon("BookOpen", 18) + t("recipe"), "teal cta")}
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
      ? t("slot") + (idx - 47)
      : "ABCDEF"[idx % 6] + (1 + Math.floor(idx / 6))) +
    " · " +
    (id ? n(id) : t("empty")) +
    (src ? " · " + src.charges + "/" + src.capacity + " · " + n(src.item) : "");
  const extra =
    choices && choices.length > 1 && src
      ? btn(
          "switch:" + id,
          art(src.item) + icon("ArrowRightLeft", 11),
          "switch",
          t("switchItem") + " · " + n(src.item),
        )
      : "";
  return `<div class="tile"><button type="button" class="cell ${id ? "has" : ""} ${sel === idx ? "selected" : ""} ${targets.has(idx) ? "target" : ""} ${highlight === idx ? "hinted" : ""}" data-slot="${idx}" data-item="${id || ""}" aria-label="${label}" aria-pressed="${sel === idx}">${id ? equipment(s, id) : ""}</button>${extra}</div>`;
}
export function chrome(s: State, room: number) {
  const stage = stageOf(s),
    level = s.levels[stage];
  return `<header>
 ${btn("shop", art("Laden") + `<span>${n(rooms[room])}<small>${s.stage === 4 ? n(rooms[3]) : t("progress") + " " + level * 20 + " %"}</small></span>` + icon("ChevronDown", 18), "location")}
 <h1>${art("Mütze")}<span>Merge</span>Kitchen</h1>
 <div class="utilities"><span class="balance">${art("Münze")}<b id="coins">${s.coins}</b></span>${btn("help", icon("CircleHelp", 26), "round", t("help"))}${btn("settings", icon("Settings", 25), "round", t("settings"))}</div></header>`;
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
     ? `<span class="caption">${t("nextUpgrade")}</span>${art(item)}<b>${n(item)}</b>
 <span class="meter"><i style="width:${Math.min(100, (s.coins * 100) / cost)}%"></i>${cash(s.coins + " / " + cost)}</span>
 <span class="cta ${can ? "green" : "gold"}">${art("Hammer")}${t("upgrade")}</span>`
     : `${art("Pokal")}<b>${s.stage === 4 ? n(rooms[3]) : t("finale")}</b><span class="cta gold">${t("view")}</span>`
 }
 </button>
 <nav>${btn("book", art("Rezepte") + n("Rezepte"))}${btn("storage", art("Lager") + n("Lager") + (s.pending.length ? "<em>!</em>" : ""))}${btn("shop", art("Hammer") + t("progress") + (can ? "<em>!</em>" : ""), "mobile")}${btn("help", icon("CircleHelp", 33) + t("help"), "mobile")}</nav>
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
      ? `<div class="held">${art(slot(s, sel)!)}<b>${message}</b>${btn("inspect:" + slot(s, sel), icon("Info"), "round", t("origin"))}${btn("storage", icon("PackageOpen"), "round", n("Lager"))}${btn("discard", icon("Trash2"), "round", t("remove"))}${btn("cancel", icon("X"), "round", t("cancel"))}</div>`
      : btn(
          "hint",
          guest(0) +
            "<span>" +
            (tips ? message : t("showHint")) +
            "</span>" +
            icon("ChevronRight"),
          "tip",
        );
  return (
    chrome(s, room) +
    `<section class="play">
 <div id="orders" class="count${s.orders.length}">${s.orders.map((o) => order(s, o, o.id === focused)).join("")}</div>
 <div class="center">
 <div class="wood"><div id="board" aria-label="${t("board")}">${s.board.map((item, i) => cell(s, i, item, sel, mark, targets)).join("")}</div></div></div>
 <div class="guide">${guide}${s.undo ? btn("undo", icon("RotateCcw") + t("undo"), "undo") : ""}</div>
 ${side(s)}
 </section>
 <footer><a class="all" href="https://games.gehri.xyz/">${icon("Grid2x2", 16)}${t("allGames")}</a>${version()}</footer>`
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

// SPDX-License-Identifier: AGPL-3.0-or-later
import { assetPath, type State, type Engine } from "./engine";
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
  recipes,
  recipe,
  de,
  backgrounds,
} from "./content";
import {
  nextText,
  btn,
  stageOf,
  possible,
  version,
  cell,
  cash,
  scene,
  timer,
  slot,
} from "./view";
import { nextStep } from "./guide";

export function frame(title: string, html: string, back = "") {
  return `<div class="dhead">${back ? btn(back, icon("ChevronLeft"), "round", t("undo")) : ""}<h2 id="modalTitle">${title}</h2>${btn("close", icon("X"), "round", t("close"))}</div><div class="dcontent">${html}</div>`;
}
function trail(id: string, seen: Set<string>, steps: string[]) {
  if (seen.has(id)) return;
  seen.add(id);
  const r = recipe(id);
  if (!r) {
    const source = ingredients.find((x) => x[2].includes(id))![0];
    steps.push(
      `<div class="line">${art(source)} ${n(source)} ${icon("ArrowRight", 17)} ${art(id)} ${n(id)}</div>`,
    );
    return;
  }
  for (const i of r.parts) trail(i, seen, steps);
  steps.push(
    `<div class="line"><div class="parts">${r.parts.map((i) => '<span title="' + n(i) + '">' + art(i) + "<small>" + labelOf(i) + "</small></span>").join("+")}</div><span class="method">${r.device === "Brett" ? icon("ArrowRight") : art(r.device)}<small>${r.device === "Brett" ? t("merge") : n(r.device) + " · " + r.time + "s"}</small></span><span>${art(id)}<small>${labelOf(id)}</small></span></div>`,
  );
}
export function detail(s: State, items: string[], orderId?: number, back = "") {
  const steps: string[] = [],
    seen = new Set<string>();
  items.forEach((item) => trail(item, seen, steps));
  const r = recipe(items[0]);
  const step = nextStep(s, items);
  const order = s.orders.find((o) => o.id === orderId);
  const hint =
    order?.final && s.pending.length ? t("placeFirst") : nextText(s, step);
  return frame(
    titleOf(items),
    `<div class="next">${icon("Sparkles")}<b>${hint}</b></div>
 ${order ? btn("follow:" + order.id, t("proceed") + icon("ArrowRight"), "green cta") : ""}
 ${!orderId && r?.reward && s.stage >= 2 && r.stage <= s.stage ? btn("reserve:" + r.name, s.reserved === r.name ? t("clearRequest") : t("reserve"), "teal cta") : ""}
 <h3>${t("directions")}</h3>${steps.join("")}`,
    back,
  );
}
export function book(s: State) {
  const html = rooms
    .map(
      (
        room,
        i,
      ) => `<h3>${n(room)}${i >= s.stage ? icon("LockKeyhole", 16) : ""}</h3>
 <div class="grid">${recipes
   .filter((r) => r.stage === i + 1 && r.reward)
   .map((r) =>
     btn(
       "recipe:" + r.name,
       art(r.name) +
         "<span>" +
         labelOf(r.name) +
         "</span>" +
         (s.served.includes(r.name)
           ? "<em>" + icon("Check", 14) + "</em>"
           : ""),
       i >= s.stage ? "locked" : "",
     ),
   )
   .join("")}</div>`,
    )
    .join("");
  return frame(
    n("Rezepte") + " · " + s.served.length + "/21",
    (s.reserved
      ? "<p>" + t("nextRequest") + " · " + n(s.reserved) + "</p>"
      : "") + html,
  );
}
export function storage(s: State, sel: number | null) {
  const k = s.storage.filter(Boolean).length;
  const gifts = s.pending
    .map((x) =>
      btn("claim:" + x, art(x) + n(x) + " · " + t("place"), "cta green"),
    )
    .join("");
  return frame(
    n("Lager") + " · " + k + " / 12",
    gifts +
      "<p>" +
      (sel === null
        ? t("pickIngredient")
        : n(slot(s, sel)!) + " · " + t("chooseSlot")) +
      '</p><div class="shelf">' +
      s.storage.map((x, i) => cell(s, i + 48, x, sel, -1, new Set())).join("") +
      "</div>",
  );
}
function challenge(s: State) {
  const c = s.challenge;
  const names = {
    kitchens: t("kitchens"),
    specials: t("specials"),
    oven: t("ovenDishes"),
    devices: t("appliances"),
  };
  const sub =
    c.kind === "oven"
      ? t("goalOven")
      : c.kind === "devices"
        ? t("goalAppliances")
        : c.kind === "kitchens"
          ? t("goalKitchen")
          : t("goalSpecials");
  return `<div class="challenge">${art("Pokal")}<b>${names[c.kind]} · ${c.progress.length}/3</b><p>${sub}</p>${c.progress.map((x) => n(rooms[Number(x) - 1] || x)).join(" · ")}<p>${icon("Star", 16)} ${c.stars} · ${c.medals.map((x) => names[x as keyof typeof names]).join(" · ")}</p></div>`;
}
export function shop(s: State, room: number) {
  const level = s.levels[room],
    cost = prices[room][level],
    k = stageOf(s);
  const active = upgrades[room * 5 + level];
  const view = `<div class="preview" style="background-image:url(${assetPath("art/" + backgrounds[room] + ".webp")})">${scene(s, room)}</div>`;
  const tabs = rooms
    .slice(0, 3)
    .map((id, i) =>
      btn(
        "room:" + i,
        (k < i ? icon("LockKeyhole", 14) : "") + n(id),
        room === i ? "teal" : "",
      ),
    )
    .join("");
  const row =
    level === 5
      ? "<p>" + t("fullyUpgraded") + "</p>"
      : `<div class="purchase">${art(active)}<div><b>${n(active)}</b><p>${cash(s.coins + " / " + cost)}</p></div>${btn("buy:" + room + ":" + (level + 1), t("upgrade"), "cta " + (cost <= s.coins ? "green" : "gold"))}</div>`;
  const final =
    level === 5 && room === k && s.stage < 4
      ? s.orders.find((o) => o.final)
      : undefined;
  return frame(
    t("restaurants"),
    `<div class="tabs">${tabs}</div>${view}
 <h3>${n(rooms[room])} · ${level * 20} %</h3>
 <div class="progress">${upgrades
   .slice(room * 5, room * 5 + 5)
   .map(
     (u, i) =>
       '<span class="' +
       (level > i ? "built" : "") +
       '">' +
       art(u) +
       "<small>" +
       labelOf(u) +
       "</small></span>",
   )
   .join("")}</div>
 ${row}${final ? btn("order:" + final.id, t("finale") + " · " + titleOf(final.items), "cta teal") : ""}
 ${s.stage === 4 ? btn("decorate:" + room, (s.decorated[room] ? t("removeBunting") : t("bunting")) + (s.owned[room] ? "" : cash(30)), "cta gold") + challenge(s) : ""}`,
  );
}
export function device(s: State, id: string, engine: Engine) {
  const d = s.devices[id],
    pick = s.storage.indexOf(null);
  if (d.recipe) {
    const recipeId = d.recipe;
    const routes = Object.keys(s.devices).filter(
      (dest) =>
        !engine.apply(s, {
          type: "collect",
          device: id,
          to: s.board.indexOf(dest),
        }).error,
    );
    return frame(
      n(id),
      `<div class="hero">${art(recipeId)}<h3>${n(recipeId)}</h3></div>` +
        (d.ready
          ? btn("collect:" + id, t("collect"), "green cta") +
            (pick >= 0
              ? btn("collect:" + id + ":" + (pick + 48), n("Lager"), "cta gold")
              : "") +
            routes
              .map((x) =>
                btn(
                  "collect:" + id + ":" + s.board.indexOf(x),
                  art(x) + (id === x ? t("reprocess") : n(x)),
                  "teal cta",
                ),
              )
              .join("")
          : '<div class="next">' +
            icon("Timer") +
            timer(d.readyAt!) +
            "</div>"),
    );
  }
  const options = possible(s, id);
  const toStorage = s.board.every(Boolean) && pick >= 0;
  const loaded = d.inputs
    .map((x, i) =>
      btn(
        "unload:" + id + ":" + i + (toStorage ? ":" + (48 + pick) : ""),
        art(x) +
          n(x) +
          (toStorage ? icon("ArrowRight", 16) + n("Lager") : icon("X", 16)),
        "chip",
      ),
    )
    .join("");
  const swaps =
    s.board.every(Boolean) && pick < 0
      ? d.inputs
          .flatMap((x, i) =>
            [...new Set([...s.board, ...s.storage])].map((y) => {
              const to = [...s.board, ...s.storage].indexOf(y);
              if (
                !y ||
                x === y ||
                engine.apply(s, { type: "unload", device: id, index: i, to })
                  .error
              )
                return "";
              return btn(
                "unload:" + id + ":" + i + ":" + to,
                n(x) + icon("ArrowRightLeft") + n(y),
                "chip",
              );
            }),
          )
          .join("")
      : "";
  return frame(
    n(id),
    `<div class="intro">${art(id)}<div>${!s.tutorials.includes(id) ? t("firstDevice") : t("options")}</div></div>
 <div class="chips">${loaded}${swaps}</div>
 ${options
   .map(
     (
       r,
     ) => `<div class="dishrow">${art(r.name)}<span><b>${labelOf(r.name)}</b><small>${r.rest.length ? t("needed") + " · " + titleOf(r.rest) : r.time + " s"}</small></span>
 ${r.rest.length ? btn("explain:" + r.name + ":" + id, icon("BookOpen"), "round", n(r.name)) : `<button class="green cta" data-cook="${r.name}" data-act="cook:${id}:${r.name}">Start</button>`}</div>`,
   )
   .join("")}
 ${btn("close", t("backToBoard"), "cta teal")}`,
  );
}
export function settings(online: boolean, tips: boolean, volume: number) {
  const fs = document.fullscreenElement;
  return frame(
    t("settings"),
    `<div class="tabs">${btn("de", "Deutsch", de ? "teal" : "")}${btn("en", "English", de ? "" : "teal")}</div>
 <label class="volume">${icon("Volume2")}${t("volume")}<input type="range" min="0" max="100" step="5" value="${volume}"></label>
 ${btn("tips", t("hints") + " · " + (tips ? t("on") : t("off")), "cta teal")}
 ${document.fullscreenEnabled ? btn("screen", icon(fs ? "Minimize" : "Maximize") + t("fullscreen"), "cta gold") : ""}
 <p id="online">${online ? t("offlineReady") : t("offlineChecking")}</p>
 <div class="about">${version(true)}</div>`,
  );
}
export function help() {
  return frame(
    t("howToPlay"),
    [
      [art("Kornkorb"), t("helpSources")],
      [art("Ähre") + art("Ähre"), t("helpMerging")],
      [art("Ofen"), t("helpDevice")],
      [art("Brötchen"), t("helpOrder")],
      [art("Lager"), t("helpStorage")],
      [icon("Hand"), t("helpKeyboard")],
    ]
      .map(
        ([pic, body]) =>
          '<div class="intro"><span>' +
          pic +
          "</span><div>" +
          body +
          "</div></div>",
      )
      .join("") + btn("close", t("letsCook"), "cta green"),
  );
}

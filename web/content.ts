// SPDX-License-Identifier: AGPL-3.0-or-later
import { translate, type Message } from "./messages";
import data from "./catalog.json";
import {
  Settings,
  CircleHelp,
  X,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Check,
  ArrowRight,
  Grid2x2,
  LockKeyhole,
  Sparkles,
  RotateCcw,
  Trash2,
  Hand,
  Timer,
  Star,
  CircleCheck,
  Info,
  Volume2,
  ArrowDown,
  PackageOpen,
  Maximize,
  BookOpen,
  Minimize,
  ArrowRightLeft,
  type IconNode,
} from "lucide";

export const icons = {
  Settings,
  CircleHelp,
  X,
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  Check,
  ArrowRight,
  Grid2x2,
  LockKeyhole,
  Sparkles,
  RotateCcw,
  Trash2,
  Hand,
  Timer,
  Star,
  CircleCheck,
  Info,
  Volume2,
  ArrowDown,
  PackageOpen,
  Maximize,
  BookOpen,
  Minimize,
  ArrowRightLeft,
};
export function icon(name: keyof typeof icons, size = 22) {
  const children: IconNode = icons[name];
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${children
    .map(
      ([tag, attr]) =>
        "<" +
        tag +
        " " +
        Object.entries(attr)
          .map(([k, v]) => k + '="' + v + '"')
          .join(" ") +
        "/>",
    )
    .join("")}</svg>`;
}
export const rooms = ["Backstube", "Marktcafé", "Suppenküche", "Endlosmodus"];
export const backgrounds = ["bakery", "market", "kitchen"];
export const upgrades =
  "Auslage Fliesen Mehlregal Sitzbank Leuchtschild Marktschirm Obsttheke Saftbar Terrasse Lichterkette Kupferregal Kräuterfenster Gemüsetisch Familientisch Laternen".split(
    " ",
  );
export const sprites: Record<string, [string, number]> = {};
export const english: Record<string, string> = {};
function register(sheet: string, ids: string[], names: string) {
  ids.forEach((id, i) => {
    sprites[id] = [sheet, i];
    english[id] = names.split("|")[i];
  });
}
register(
  "pantry",
  "Kornkorb Obstkiste Milchkanne Ofen Ähre Mehl Teig Brötchen Apfel Apfelstücke Erdbeere Erdbeerschale Milch Käse Käsestulle Milchbrot".split(
    " ",
  ),
  "Wheat basket|Fruit crate|Milk churn|Oven|Wheat|Flour|Dough|Bread roll|Apple|Apple slices|Strawberry|Bowl of berries|Milk|Cheese|Cheese toast|Milk bread",
);
register(
  "cafe",
  "Beerenkuchen Apfelstrudel Mixer Beerenpüree Beerenshake Apfelsaft Fruchtduo Apfelmilch Käsetasche Beerenplunder Gemüsekorb Topf Tomate Tomatenstücke Karotte Karottenstücke".split(
    " ",
  ),
  "Berry cake|Apple strudel|Blender|Berry purée|Berry shake|Apple juice|Fruit duo|Apple milk|Cheese puff|Berry Danish|Veggie basket|Pot|Tomato|Tomato wedges|Carrot|Carrot slices",
);
register(
  "soup",
  "Tomatenpüree Tomatencremesuppe Croûtons Karottensuppe Gemüseeintopf Ofengemüse Karottensaft Beerenauflauf Marktsmoothie Käsetopf Rezepte Lager Münze Hammer Laden Mütze".split(
    " ",
  ),
  "Tomato purée|Cream of tomato|Croutons|Carrot soup|Vegetable stew|Roast vegetables|Carrot juice|Berry crumble|Market smoothie|Cheese fondue|Recipes|Storage|Coin|Hammer|Shop|Hat",
);
register(
  "upgrades",
  [...upgrades, "Pokal"],
  "Display case|Tiles|Flour shelf|Bench|Neon sign|Parasol|Fruit stall|Juice bar|Terrace|Fairy lights|Copper shelf|Herb window|Vegetable table|Family table|Lanterns|Trophy",
);
Object.assign(english, {
  Backstube: "Bakery",
  Marktcafé: "Market Café",
  Suppenküche: "Soup Kitchen",
  Endlosmodus: "Endless mode",
  Brett: "Board",
});
export function art(id: string, cls = "") {
  const [sheet, i] = sprites[id];
  return `<i aria-hidden="true" class="art ${sheet} ${cls}" style="background-position:${((i % 4) * 100) / 3}% ${(Math.floor(i / 4) * 100) / 3}%"></i>`;
}
export type Recipe = {
  stage: number;
  name: string;
  device: string;
  parts: string[];
  time: number;
  reward: number;
};
export const recipes = (
  [...data.dishes, ...data.prep] as [
    number,
    string,
    string,
    string[],
    number,
    number,
  ][]
).map(([stage, name, device, parts, time, reward]) => ({
  stage,
  name,
  device,
  parts,
  time,
  reward,
}));
export const recipe = (id: string) => recipes.find((r) => r.name === id);
export const ingredients = data.sources as [string, number, string[]][];
export const prices = data.costs;
export function setting(name: string) {
  try {
    return localStorage.getItem("mergekitchen:" + name);
  } catch {
    return null;
  }
}
export function remember(name: string, value: string) {
  try {
    localStorage.setItem("mergekitchen:" + name, value);
  } catch {
    /* Keep the in-memory preference. */
  }
}
const browserLang =
  typeof navigator === "undefined"
    ? "en"
    : (navigator.languages || [])
        .map((l) => l.split("-")[0])
        .find((l) => l === "de" || l === "en");
export let de = (setting("language") || browserLang) === "de";
export function language(german: boolean) {
  de = german;
  remember("language", de ? "de" : "en");
}
export const nameOf = (x: string) => (de ? x : english[x] || x);
export const tr = (key: Message, params?: Record<string, string>) =>
  translate(key, de, params);
export const titleOf = (ids: string[]) => ids.map(nameOf).join(" + ");
export const clock = (ts: number) =>
  Math.max(0, Math.ceil((ts - Date.now()) / 1000)) + " s";

// Break only between words in compound labels, including on narrow cards.
// Keep plain names for speech, programmatic labels and saved identifiers.
const breaks: Record<string, string> = {
  Erdbeerschale: "Erdbeer|schale",
  Tomatencremesuppe: "Tomaten|creme|suppe",
  Karottensuppe: "Karotten|suppe",
  Apfelstrudel: "Apfel|strudel",
  Beerenkuchen: "Beeren|kuchen",
  Gemüseeintopf: "Gemüse|eintopf",
  Ofengemüse: "Ofen|gemüse",
  Karottensaft: "Karotten|saft",
  Beerenauflauf: "Beeren|auflauf",
  Marktsmoothie: "Markt|smoothie",
  Beerenplunder: "Beeren|plunder",
  Beerenshake: "Beeren|shake",
  Tomatenstücke: "Tomaten|stücke",
  Karottenstücke: "Karotten|stücke",
  Tomatenpüree: "Tomaten|püree",
  Beerenpüree: "Beeren|püree",
  Apfelstücke: "Apfel|stücke",
  Käsetasche: "Käse|tasche",
  Leuchtschild: "Leucht|schild",
  Marktschirm: "Markt|schirm",
  Obsttheke: "Obst|theke",
  Lichterkette: "Lichter|kette",
  Kupferregal: "Kupfer|regal",
  Kräuterfenster: "Kräuter|fenster",
  Gemüsetisch: "Gemüse|tisch",
  Familientisch: "Familien|tisch",
  Mehlregal: "Mehl|regal",
};
export const labelOf = (id: string) =>
  de && breaks[id] ? breaks[id].split("|").join("<wbr>") : nameOf(id);

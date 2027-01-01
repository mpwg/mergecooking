// SPDX-License-Identifier: AGPL-3.0-or-later

/** Item IDs are stable catalogue keys. Times are Unix milliseconds. */
export interface Source {
  item: string;
  charges: number;
  capacity: number;
  nextAt: number | null;
}

export interface Device {
  inputs: string[];
  recipe: string | null;
  readyAt: number | null;
  ready: boolean;
}

export interface Order {
  id: number;
  items: string[];
  reward: number;
  final: boolean;
}

export interface State {
  schema: 1;
  now: number;
  board: (string | null)[];
  storage: (string | null)[];
  sources: Record<string, Source>;
  devices: Record<string, Device>;
  pending: string[];
  orders: Order[];
  coins: number;
  stage: 1 | 2 | 3 | 4;
  levels: number[];
  delivered: number;
  served: string[];
  reserved: string | null;
  undo: { slot: number; item: string } | null;
  tutorials: string[];
  challenge: {
    kind: "kitchens" | "specials" | "oven" | "devices";
    progress: string[]; // Restaurant IDs "1"..."3", recipe IDs or device IDs
    medals: string[];
    stars: number;
  };
  owned: boolean[];
  decorated: boolean[];
}

// Slots 0–47 are on the board, 48–59 in storage. Moving to a device loads it.
export type Action =
  | { type: "tick" }
  | { type: "move"; from: number; to: number }
  | { type: "produce"; source: string }
  | { type: "configure"; source: string; item: string }
  | { type: "cook"; device: string; recipe: string }
  | { type: "unload"; device: string; index: number; to?: number }
  | { type: "collect"; device: string; to?: number } // Device's own slot continues cooking
  | { type: "serve"; id: number }
  | { type: "upgrade"; stage: number; level: number } // Target level, 1–5
  | { type: "claim"; item: string; to?: number }
  | { type: "discard"; slot: number }
  | { type: "undo" }
  | { type: "reserve"; item: string | null }
  | { type: "tutorial"; device: string }
  | { type: "decorate"; stage: number; enabled: boolean }; // First activation costs 30

export interface Engine {
  newGame(now?: number): State;
  apply(
    state: State,
    action: Action,
    now?: number,
  ): { state: State; error: string | null };
  valid(value: unknown): value is State;
}

interface KitchenExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  kitchen_input(length: number): number;
  kitchen_run(): number;
  kitchen_length(): number;
}

declare const __ASSET_PREFIX__: string;
export function assetPath(path: string) {
  return (
    (typeof __ASSET_PREFIX__ === "string" ? __ASSET_PREFIX__ : "./") + path
  );
}

export async function loadEngine(
  url: string | ArrayBuffer = assetPath("game.wasm"),
): Promise<Engine> {
  const binary =
    typeof url === "string" ? await (await fetch(url)).arrayBuffer() : url;
  const { instance } = await WebAssembly.instantiate(binary);
  const wasm = instance.exports as KitchenExports;
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true });

  function send<T>(request: unknown): T | false {
    const bytes = encoder.encode(JSON.stringify(request));
    const input = wasm.kitchen_input(bytes.length);
    if (!input) return false;
    new Uint8Array(wasm.memory.buffer, input, bytes.length).set(bytes);
    const output = wasm.kitchen_run();
    const response = new Uint8Array(
      wasm.memory.buffer,
      output,
      wasm.kitchen_length(),
    );
    return JSON.parse(decoder.decode(response)) as T | false;
  }

  return {
    newGame(now = Date.now()) {
      const state = send<State>({ type: "new", now: Math.trunc(now) });
      if (!state) throw new Error("Cannot initialize the kitchen");
      return state;
    },
    apply(state, action, now = Date.now()) {
      const result = send<{ state?: State; error: string | null }>({
        type: "act",
        state,
        action,
        now: Math.trunc(now),
      });
      if (!result) return { state, error: "invalidState" };
      return { state: result.state ?? state, error: result.error };
    },
    valid(value: unknown): value is State {
      try {
        return send<boolean>({ type: "valid", state: value }) === true;
      } catch {
        return false;
      }
    },
  };
}

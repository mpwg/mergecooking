// SPDX-License-Identifier: AGPL-3.0-or-later
export class SaveError extends Error {
  constructor(
    readonly code: "stale" | "damaged" | "unavailable",
    readonly hasBackup = false,
  ) {
    super(code);
  }
}

interface Snapshot<State> {
  schema: 1;
  gameId: string;
  revision: number;
  state: State;
}

// Compare and replace under one IndexedDB lock, including the backup. Only
// report success after commit, since a quota error can follow a successful put.
function transaction<T>(
  mode: IDBTransactionMode,
  apply: (games: IDBObjectStore, current: unknown, backup: unknown) => T,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const unavailable = new SaveError("unavailable");
    const open = indexedDB.open("mergekitchen", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("games");
    open.onerror = () => reject(unavailable);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction("games", mode);
        const games = tx.objectStore("games");
        const current = games.get("current");
        const backup = games.get("backup");
        let result: T;
        tx.oncomplete = () => resolve(result);
        tx.onabort = () => reject(unavailable);
        backup.onsuccess = () => {
          try {
            result = apply(games, current.result, backup.result);
          } catch (error) {
            tx.abort();
            reject(error instanceof SaveError ? error : unavailable);
          }
        };
      } catch {
        reject(unavailable);
      } finally {
        db.close();
      }
    };
  }).catch((error) => {
    throw error instanceof SaveError ? error : new SaveError("unavailable");
  });
}

export class GameStore<State> {
  private last: Snapshot<State> | null = null;

  constructor(private readonly validate: (state: unknown) => boolean) {}

  private valid(value: unknown): value is Snapshot<State> {
    const save = value as Partial<Snapshot<State>> | null;
    try {
      return (
        save?.schema === 1 &&
        typeof save.gameId === "string" &&
        save.gameId.length > 0 &&
        typeof save.revision === "number" &&
        Number.isSafeInteger(save.revision) &&
        save.revision > 0 &&
        this.validate(save.state)
      );
    } catch {
      return false;
    }
  }

  private read(current: unknown, backup: unknown): Snapshot<State> | null {
    if (current === undefined && backup === undefined) return null;
    if (!this.valid(current))
      throw new SaveError("damaged", this.valid(backup));
    return current;
  }

  async load(): Promise<State | null> {
    this.last = await transaction("readonly", (_, current, backup) =>
      this.read(current, backup),
    );
    return this.last?.state ?? null;
  }

  async save(state: State): Promise<void> {
    const expected = this.last;
    this.last = await transaction("readwrite", (games, current, backup) => {
      const saved = this.read(current, backup);
      if (
        saved?.gameId !== expected?.gameId ||
        saved?.revision !== expected?.revision
      ) {
        throw new SaveError("stale");
      }
      const next: Snapshot<State> = {
        schema: 1,
        gameId: saved?.gameId ?? crypto.randomUUID(),
        revision: (saved?.revision ?? 0) + 1,
        state,
      };
      if (!this.valid(next)) throw new SaveError("unavailable");
      games.put(saved ?? next, "backup");
      games.put(next, "current");
      return next;
    });
  }

  async recover(): Promise<State> {
    this.last = await transaction("readwrite", (games, current, backup) => {
      if (this.valid(current)) throw new SaveError("stale");
      if (!this.valid(backup)) throw new SaveError("damaged");
      // Preserve the original for future migrations, then start a new lineage
      // so no open tab can overwrite the repaired game with its old revision.
      const restored = { ...backup, gameId: crypto.randomUUID(), revision: 1 };
      if (current !== undefined)
        games.add(current, "damaged:" + restored.gameId);
      games.put(restored, "current");
      return restored;
    });
    return this.last.state;
  }
}

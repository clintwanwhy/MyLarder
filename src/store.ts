import { invoke, isTauri } from "@tauri-apps/api/core";
import { modeError, resetCheck, demo, schema, Stock, Item } from "./model";
import { useSyncExternalStore } from "react";
export const desktop = isTauri();
const name = "inventory.json";
const unpack = (raw: string) =>
  schema.parse(JSON.parse(raw.replace(/^\uFEFF/, "")));
const pack = (stock: Stock) => JSON.stringify(stock, null, 2);
const read = async () =>
  desktop ? invoke<string | null>("read") : localStorage.getItem(name);
async function write(base: string | null, data: string) {
  if (desktop) return invoke<boolean>("write", { base, data });
  if (localStorage.getItem(name) !== base) return false;
  localStorage.setItem(name, data);
  return true;
}
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
export function merge(
  base: Item[],
  local: Item[],
  disk: Item[],
  prefer?: "local" | "disk",
) {
  const by = (items: Item[]) => new Map(items.map((b) => [b.id, b]));
  const a = by(base),
    l = by(local),
    r = by(disk);
  const order = (x: Item[]) =>
    x.map((b) => b.id).filter((id) => a.has(id) && l.has(id) && r.has(id));
  const orig = order(base),
    left = order(local),
    right = order(disk);
  let conflict = !same(orig, left) && !same(orig, right) && !same(left, right);
  const localFirst = !same(orig, left) && (!conflict || prefer === "local");
  const ids = new Set(
    (localFirst ? [...local, ...disk] : [...disk, ...local]).map((b) => b.id),
  );
  const items: Item[] = [];
  for (const id of ids) {
    const x = a.get(id),
      y = l.get(id),
      z = r.get(id);
    let chosen = same(x, y) ? z : y;
    if (!same(x, y) && !same(x, z) && !same(y, z)) {
      conflict = true;
      chosen = prefer === "disk" ? z : y;
    }
    if (chosen) items.push(chosen);
  }
  // Validate the combined result of concurrent edits.
  if (
    modeError(base, items) ||
    !schema.safeParse({ schema_version: 1, items }).success
  ) {
    return { conflict: true, items: prefer === "disk" ? disk : local };
  }
  return { conflict, items };
}
type View = { items: Item[]; error: string; conflict: boolean; ready: boolean };
let view: View = { items: [], error: "", conflict: false, ready: false };
const listeners = new Set<() => void>();
function update(p: Partial<View>) {
  view = { ...view, ...p };
  listeners.forEach((f) => f());
}
export function useStore() {
  return useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => {
        listeners.delete(f);
      };
    },
    () => view,
  );
}
let base: string | null = null,
  busy = false,
  dirty = false,
  first = true,
  failures = 0;
export function change(items: Item[]) {
  if (view.error || view.conflict || !view.ready) return;
  const valid = schema.parse({ schema_version: 1, items });
  dirty = true;
  update({ items: valid.items });
  void sync();
}
export async function clearInventory(expected: Item[]) {
  while (busy) await new Promise((resolve) => setTimeout(resolve, 40));
  if (!view.ready || view.error || view.conflict || dirty || !base)
    throw Error("请先完成库存同步，再重试清空");
  if (view.items !== expected || !expected.length)
    throw Error("库存已变更，请重新确认");
  busy = true;
  try {
    // Never merge a bulk deletion into a newer inventory. Desktop save
    // backs up the exact previous file before replacing it.
    const data = pack({ schema_version: 1, items: [] });
    if (!(await write(base, data))) throw Error("库存已变更，请重新确认");
    base = data;
    update({ items: [] });
  } finally {
    busy = false;
    void sync();
  }
}
export async function relocate(target: string) {
  while (busy) await new Promise((resolve) => setTimeout(resolve, 40));
  if (dirty) await sync();
  if (busy || dirty || !base || view.error || view.conflict)
    throw Error("请先完成库存同步，再重试迁移");
  busy = true;
  try {
    return await invoke<boolean>("move_database", { target, expected: base });
  } finally {
    busy = false;
    void sync();
  }
}
export async function sync(prefer?: "local" | "disk") {
  if (busy || (view.conflict && !prefer)) return;
  busy = true;
  try {
    const raw = await read();
    if (raw === null) {
      if (base !== null || !first)
        throw Error("未找到库存文件，请在数据目录恢复 inventory.json");
      const seed = pack(demo());
      if (!(await write(null, seed))) return;
      base = seed;
      update({ items: unpack(seed).items, ready: true, error: "" });
    } else if (raw !== base) {
      const next = unpack(raw);
      const before = base ? unpack(base).items : [];
      const invalid = base && modeError(before, next.items);
      if (invalid) throw Error(invalid);
      // An agent may have changed a quantity without supplying the check time.
      const previous = new Map(before.map((b) => [b.id, b]));
      const adjusted = next.items.map((b) => resetCheck(previous.get(b.id), b));
      const needsStamp = adjusted.some((b, i) => b !== next.items[i]);
      next.items = adjusted;
      if (dirty && base) {
        const m = merge(before, view.items, next.items, prefer);
        if (m.conflict && !prefer) {
          update({ conflict: true, error: "" });
          return;
        }
        update({ items: m.items, conflict: false });
      } else {
        if (desktop) await invoke("snapshot", { data: raw });
        if (dirty) return;
        update({ items: next.items, ready: true });
      }
      if (needsStamp) dirty = true;
      base = raw;
    }
    first = false;
    if (dirty) {
      const sent = view.items;
      const data = pack(schema.parse({ schema_version: 1, items: sent }));
      if (!(await write(base, data))) return;
      base = data;
      dirty = view.items !== sent;
    }
    failures = 0;
    if (view.error || view.conflict) update({ error: "", conflict: false });
  } catch (e) {
    if (++failures >= 2)
      update({
        error: "同步暂停，请检查 inventory.json · " + String(e).slice(0, 140),
      });
  } finally {
    busy = false;
  }
}
setInterval(() => void sync(), 400);
window.addEventListener("focus", () => void sync());
void sync();

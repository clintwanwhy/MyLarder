import { z } from "zod";
export const categories = ["食材", "调味料"] as const;
const legacySeasonings = new Set(
  "盐 食盐 海盐 精盐 白糖 白砂糖 糖 红糖 冰糖 鸡精 鸡粉 味精 酱油 生抽 老抽 蒸鱼豉油 蚝油 鱼露 料酒 醋 米醋 香醋 陈醋 白醋 黑醋 香油 芝麻油 花椒油 辣椒油 黑胡椒 白胡椒 胡椒粉 黑胡椒粉 白胡椒粉 辣椒粉 孜然粉 五香粉 花椒 八角 桂皮 香叶 甜面酱 豆瓣酱 辣椒酱 番茄酱 沙拉酱 芥末 芝麻酱".split(
    " ",
  ),
);
export function categoryOf(b: Item) {
  return b.category ?? (legacySeasonings.has(b.name) ? "调味料" : "食材");
}
export const places = ["常温", "冷藏", "冷冻"] as const;
export const packages = ["无包装", "未开封", "已开封"] as const;
export const types = ["普通", "短保", "无明确日期"] as const;
export const units = ["小时", "天", "月", "年"] as const;
export const names =
  "鸡蛋 牛奶 吐司 生抽 番茄 牛肉 西兰花 食盐 大蒜 黄油 胡萝卜 苹果 土豆 香蕉 柠檬 洋葱".split(
    " ",
  );
const date = z
  .string()
  .refine(
    (s) =>
      /^\d{4}-\d\d-\d\d(T\d\d:\d\d(:\d\d(\.\d+)?)?(Z|[+-]\d\d:\d\d)?)?$/.test(
        s,
      ) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s.slice(0, 10)).toISOString().slice(0, 10) === s.slice(0, 10),
    "日期无效",
  );
const positive = z.number().int().positive().max(999999);
const batch = z
  .object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1).max(60),
    category: z.enum(categories).optional(),
    location: z.enum(places),
    pack: z.enum(packages),
    mode: z.enum(["余量", "数量"]),
    total: positive,
    remaining: z.number().int().min(0),
    type: z.enum(types),
    recorded_at: date,
    produced: date.optional(),
    expires: date.optional(),
    duration: positive.optional(),
    unit: z.enum(units).optional(),
    opened_at: date.optional(),
    open_duration: positive.optional(),
    open_unit: z.enum(units).optional(),
    note: z.string().optional(),
  })
  .strict();
export type Item = z.infer<typeof batch>;
export type Stock = { schema_version: 1; items: Item[] };
export const schema = z
  .object({
    schema_version: z.literal(1),
    items: z.array(
      batch.superRefine((b, c) => {
        function fail(message: string) {
          c.addIssue({ code: "custom", message });
        }
        if (b.remaining > b.total || (b.mode === "余量" && b.total !== 3))
          fail("剩余不能超过总数，余量模式总数固定为 3");
        if (b.pack === "已开封" && !b.opened_at) fail("请选择开封时间");
        if (b.pack !== "已开封" && b.opened_at) fail("请清除开封时间");
        if (b.type !== "无明确日期") {
          if (!b.expires && !(b.produced && b.duration))
            fail("请填写到期日期，或生产日期和保质时长");
          if (
            b.produced &&
            b.expires &&
            time(b.produced) > time(b.expires, true)
          )
            fail("到期日期早于生产日期");
          if (b.expires && b.produced && b.duration)
            fail("生产、到期、时长三项只需填写两项");
          if (!Number.isFinite(deadline(b).end)) fail("请检查时间范围");
        }
        if (
          b.open_duration &&
          b.opened_at &&
          !Number.isFinite(shift(b.opened_at, b.open_duration, b.open_unit))
        )
          fail("开封期限超出范围");
      }),
    ),
  })
  .strict()
  .refine(
    (s) => new Set(s.items.map((b) => b.id)).size === s.items.length,
    "批次 ID 重复",
  );
export const H = 3600000,
  D = 24 * H;
export function stamp(ms = Date.now(), clock = true) {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, clock ? 16 : 10);
}
export function time(value: string, end = false) {
  if (value.length > 10) return Date.parse(value);
  const d = new Date(value + "T00:00");
  if (end) d.setDate(d.getDate() + 1);
  return +d;
}
function shift(s: string, n: number, u: Item["unit"] = "天") {
  const d = new Date(time(s)),
    day = d.getDate();
  if (u === "小时") return +d + n * H;
  if (u === "天") d.setDate(day + n);
  else {
    d.setDate(1);
    d.setMonth(d.getMonth() + n * (u === "年" ? 12 : 1));
    const last = new Date(+d);
    last.setMonth(last.getMonth() + 1, 0);
    d.setDate(Math.min(day, last.getDate()));
  }
  return +d;
}
export function deadline(b: Item) {
  let end = Infinity,
    start = time(b.produced || b.recorded_at),
    short = b.type === "短保";
  if (b.type !== "无明确日期") {
    if (b.expires) {
      end = time(b.expires, true);
      if (!b.produced && b.duration)
        start = shift(b.expires, -b.duration, b.unit);
    } else if (b.produced && b.duration) {
      end = shift(b.produced, b.duration, b.unit);
      if (b.produced.length === 10 && b.unit !== "小时") end += D;
    }
  }
  let after = false;
  if (b.opened_at && b.open_duration) {
    const t = shift(b.opened_at, b.open_duration, b.open_unit);
    if (t < end) {
      end = t;
      start = time(b.opened_at);
      short = b.open_unit === "小时" || short;
      after = true;
    }
  }
  const span = Math.max(
    0,
    end - start - (!after && (b.expires || b.produced)?.length === 10 ? D : 0),
  );
  const window = short
    ? Math.max(12, Math.ceil((span * 0.15) / H)) * H
    : Math.min(30, Math.ceil((span * 0.15) / D)) * D;
  return { end, near: end - window, after, short, start };
}
export function state(b: Item, now = Date.now()) {
  const { end, near } = deadline(b);
  return now >= end ? "expired" : now >= near ? "soon" : "";
}
export function display(ms: number, clock = false) {
  return Number.isFinite(ms)
    ? stamp(ms, clock).replaceAll("-", ".").replace("T", " ")
    : "无明确日期";
}
export function due(b: Item) {
  const { end, short, after } = deadline(b);
  return display(
    end -
      (!after && (b.expires || b.produced)?.length === 10 && b.unit !== "小时"
        ? 1
        : 0),
    short || after,
  );
}
export const key = (b: Item) =>
  JSON.stringify([categoryOf(b), b.name, b.location, b.pack, b.mode]);
export function groups(items: Item[]) {
  const map = new Map<string, Item[]>();
  for (const b of items)
    if (b.remaining) {
      const k = key(b);
      if (!map.has(k)) map.set(k, []);
      map.get(k)!.push(b);
    }
  return [...map.values()].map((g) =>
    g.sort((a, b) => deadline(a).end - deadline(b).end),
  );
}
// The display order follows the first live batch, regardless of which pack came first.
export const cardKey = (b: Item) =>
  JSON.stringify([categoryOf(b), b.name, b.location, b.mode]);
export function cards(items: Item[], sealedOnly = false) {
  const map = new Map<string, { active: Item[]; sealed: Item[] }>();
  for (const g of groups(items)) {
    const k = cardKey(g[0]);
    const card = map.get(k) ?? { active: [], sealed: [] };
    if (g[0].pack === "未开封") card.sealed = g;
    else card.active.push(...g);
    map.set(k, card);
  }
  return [...map.values()].flatMap(({ active, sealed }) => {
    active.sort((a, b) => deadline(a).end - deadline(b).end);
    if (sealedOnly && !sealed.length) return [];
    return [
      {
        main: sealedOnly || !active.length ? sealed : active,
        reserve: sealedOnly || !active.length ? undefined : sealed[0],
      },
    ];
  });
}
export function stats(g: Item[]) {
  const sum = (k: "remaining" | "total") => g.reduce((n, b) => n + b[k], 0);
  const n = sum("remaining"),
    max = sum("total");
  return {
    n,
    max,
    level: g[0].mode === "数量" ? Math.ceil((n * 3) / max) : g[0].remaining,
  };
}
export function count(g: Item[], value: number) {
  let delta = value - stats(g).n;
  return g.map((b) => {
    const change = Math.max(
      -b.remaining,
      Math.min(delta, b.total - b.remaining),
    );
    delta -= change;
    return { ...b, remaining: b.remaining + change };
  });
}
export function fresh(name = ""): Item {
  return {
    id: crypto.randomUUID(),
    name,
    location: "常温",
    mode: "余量",
    pack: "无包装",
    remaining: 3,
    total: 3,
    type: "无明确日期",
    recorded_at: stamp(),
  };
}
export function demo(): Stock {
  const now = Date.now();
  const items = [...names, "冷冻牛肉", "冷冻吐司", "牛奶", "生抽"].map(
    (name, i) => {
      const b = fresh(name);
      b.category = categoryOf(b);
      if ([0, 1, 5, 6, 9, 10, 14].includes(i)) b.location = "冷藏";
      if ([16, 17].includes(i)) b.location = "冷冻";
      if ([1, 3].includes(i)) {
        b.pack = "已开封";
        b.opened_at = stamp(now - 12 * H);
      }
      if ([9, 16, 17, 18, 19].includes(i)) b.pack = "未开封";
      if ([0, 11, 12, 14].includes(i)) {
        b.mode = "数量";
        b.total = 6;
        b.remaining = 3;
      } else b.remaining = [3, 2, 1, 1, 3, 2, 1, 3, 2][i] || 3;
      if (i === 1) {
        b.type = "短保";
        b.produced = stamp(now - 62 * H);
        b.expires = stamp(now + 10 * H);
      }
      if ([0, 2, 18, 19].includes(i)) {
        b.type = "普通";
        b.produced = stamp(now - (i === 19 ? 355 : 4) * D, false);
        b.expires = stamp(
          now + ([8, 0, -1][i] ?? (i === 19 ? 10 : 30)) * D,
          false,
        );
      }
      return b;
    },
  );
  items.splice(1, 0, {
    ...items[0],
    id: crypto.randomUUID(),
    remaining: 5,
    expires: stamp(now + 18 * D, false),
  });
  const sealed = items.pop()!;
  const secondEgg = items.splice(1, 1)[0];
  items.splice(4, 0, sealed);
  const first = items.splice(0, 10);
  items.unshift(...[0, 5, 1, 6, 2, 7, 3, 8, 4, 9].map((i) => first[i]));
  items.splice(1, 0, secondEgg);
  items.push({ ...fresh("冷冻西兰花"), location: "冷冻" });
  return { schema_version: 1, items };
}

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
export const types = ["普通", "无明确日期"] as const;
export const units = ["小时", "天", "月", "年"] as const;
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
const currentBatch = z
  .object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1).max(60),
    category: z.enum(categories).optional(),
    location: z.enum(places),
    pack: z.enum([...packages, "独立包装"]),
    mode: z.enum(["余量", "数量", "独立包装"]),
    openings: z
      .array(date.refine((t) => t.length > 10, "开封时间需包含时分"))
      .optional(),
    total: z.number().int().positive().safe().optional(),
    remaining: z.number().int().min(0).safe(),
    type: z.enum(types),
    recorded_at: date,
    check_interval: positive.optional(),
    check_unit: z.enum(units).optional(),
    checked_at: date.optional(),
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
const batch = z.preprocess((raw) => {
  if (
    !raw ||
    typeof raw !== "object" ||
    !("type" in raw) ||
    raw.type !== "短保"
  )
    return raw;
  // Old timestamp-only items had no unit. A duration without a unit meant days.
  const legacy = raw as Record<string, unknown>;
  return {
    ...legacy,
    type: "普通",
    unit: legacy.unit ?? (legacy.duration ? "天" : "小时"),
  };
}, currentBatch);
export type Item = z.infer<typeof currentBatch>;
// Keep the established JSON value for compatibility with existing inventories.
export const modeLabel = (mode: Item["mode"]) =>
  mode === "数量" ? "散装数目" : mode;
export function modeError(previous: Item[], next: Item[]) {
  const byId = new Map(previous.map((b) => [b.id, b]));
  const live = new Map<string, Set<Item["mode"]>>();
  const group = (b: Item) =>
    JSON.stringify([categoryOf(b), b.name, b.location]);
  for (const b of next)
    if (b.remaining) {
      const k = group(b),
        modes = live.get(k) ?? new Set<Item["mode"]>();
      modes.add(b.mode);
      live.set(k, modes);
    }
  for (const b of next) {
    const old = byId.get(b.id);
    if (old && b.mode !== old.mode)
      return b.name + " 的库存模式已锁定，请删除后重新添加";
    if (
      b.mode === "数量" &&
      (b.pack !== (old?.pack ?? "无包装") ||
        b.opened_at !== old?.opened_at ||
        b.open_duration !== old?.open_duration ||
        b.open_unit !== old?.open_unit)
    )
      return "散装数目不支持设置包装或开封期限";
    if (
      b.remaining &&
      (!old?.remaining || group(old) !== group(b)) &&
      live.get(group(b))!.size > 1
    )
      return (
        b.name +
        " 在" +
        b.location +
        "已有其他库存模式，请沿用原模式或删除原批次后重新添加"
      );
  }
}
export type Stock = { schema_version: 1; items: Item[] };
export const schema = z
  .object({
    schema_version: z.literal(1),
    items: z.array(
      batch.superRefine((b, c) => {
        function fail(message: string) {
          c.addIssue({ code: "custom", message });
        }
        if (b.check_interval) {
          if (b.type !== "无明确日期")
            fail("只有「无明确日期」的食品可以设置检查周期");
          else if (!Number.isFinite(checkDate(b, b.check_interval)))
            fail("下次检查日期超出范围，请缩短检查周期");
        }
        if (b.mode === "独立包装") {
          if (
            b.pack !== "独立包装" ||
            b.opened_at ||
            !b.openings ||
            b.openings.length > b.remaining
          )
            fail("请检查独立包装的开封记录，已开封数不能超过剩余数");
          if (b.open_unit && b.open_unit !== "天" && b.open_unit !== "小时")
            fail("开封后期限仅支持天或小时");
        } else if (b.pack === "独立包装" || b.openings) fail("请检查包装模式");
        if (b.mode === "余量" && (b.total !== 3 || b.remaining > 3))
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
  )
  .superRefine(({ items }, ctx) => {
    const totals = new Map<string, number>();
    for (const b of items)
      if (b.mode !== "余量") {
        const k = cardKey(b),
          n = (totals.get(k) ?? 0) + b.remaining;
        if (!Number.isSafeInteger(n))
          ctx.addIssue({
            code: "custom",
            message: b.name + " 合计数量超出整数范围",
          });
        totals.set(k, n);
      }
  });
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
    unit = b.unit ?? "天";
  let dateOnly = false;
  if (b.type !== "无明确日期") {
    if (b.expires) {
      dateOnly = b.expires.length === 10;
      end = time(b.expires, true);
      if (!b.produced && b.duration)
        start = shift(b.expires, -b.duration, b.unit);
    } else if (b.produced && b.duration) {
      end = shift(b.produced, b.duration, b.unit);
      dateOnly = b.produced.length === 10 && unit !== "小时";
      if (dateOnly) end += D;
    }
  }
  let after = false;
  if (b.opened_at && b.open_duration) {
    const t = shift(b.opened_at, b.open_duration, b.open_unit);
    if (t < end) {
      end = t;
      start = time(b.opened_at);
      unit = b.open_unit ?? "天";
      dateOnly = false;
      after = true;
    }
  }
  if (b.mode === "独立包装" && b.opened_at) {
    unit = "小时";
    start = time(b.opened_at);
    after = true;
  }
  const span = Math.max(0, end - start - (!after && dateOnly ? D : 0));
  const days = Math.ceil((span * 0.15) / D);
  const window =
    unit === "小时"
      ? Math.max(12, Math.ceil((span * 0.15) / H)) * H
      : (unit === "天" ? Math.max(1, days) : Math.min(30, days)) * D;
  const near = Number.isFinite(end) ? end - window : Infinity;
  return { end, near, after, dateOnly, start };
}
// An empty batch retains a valid interval but has no active reminder.
function checkDate(b: Item, interval: number) {
  return shift(b.checked_at ?? b.recorded_at, interval, b.check_unit);
}
export function nextCheck(b: Item) {
  return b.type === "无明确日期" && b.check_interval && b.remaining
    ? checkDate(b, b.check_interval)
    : Infinity;
}
export function resetCheck(old: Item | undefined, b: Item, at = stamp()) {
  return old &&
    b.type === "无明确日期" &&
    b.check_interval &&
    b.remaining > 0 &&
    old.remaining !== b.remaining &&
    b.checked_at === old.checked_at
    ? { ...b, checked_at: at }
    : b;
}
export function state(b: Item, now = Date.now()) {
  const { end, near } = deadline(b);
  return now >= end
    ? "expired"
    : now >= near
      ? "soon"
      : now >= nextCheck(b)
        ? "inspect"
        : "";
}
export function display(ms: number, clock = false) {
  return Number.isFinite(ms)
    ? stamp(ms, clock).replaceAll("-", ".").replace("T", " ")
    : "无明确日期";
}
export function due(b: Item) {
  const { end, dateOnly } = deadline(b);
  return display(dateOnly ? end - 1 : end, !dateOnly);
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
    if (g[0].mode === "独立包装") {
      if (!sealedOnly || g.some((b) => unopened(b) > 0))
        map.set(cardKey(g[0]), { active: g, sealed: [] });
      continue;
    }
    const k = cardKey(g[0]);
    const card = map.get(k) ?? { active: [], sealed: [] };
    if (g[0].pack === "未开封") card.sealed = g;
    else card.active.push(...g);
    map.set(k, card);
  }
  return [...map.values()].flatMap(({ active, sealed }) => {
    active.sort((a, b) => deadline(a).end - deadline(b).end);
    if (active[0]?.mode === "独立包装")
      return [{ main: active, reserve: undefined }];
    if (sealedOnly && !sealed.length) return [];
    return [
      {
        main: sealedOnly || !active.length ? sealed : active,
        reserve:
          sealedOnly || !active.length || !sealed.length ? undefined : sealed,
      },
    ];
  });
}
export const remainingCount = (g: Item[]) =>
  g.reduce((n, b) => n + b.remaining, 0);
export function count(g: Item[], value: number) {
  const current = remainingCount(g);
  if (!Number.isSafeInteger(value) || value < 0) return [];
  let delta = value - current;
  return g.map((b) => {
    const change = Math.max(-b.remaining, delta);
    delta -= change;
    const remaining = b.remaining + change;
    return change ? { ...b, remaining, total: undefined } : b;
  });
}
export function unopened(b: Item) {
  return b.remaining - (b.openings?.length ?? 0);
}
export function openOne(b: Item, at = stamp()) {
  if (b.mode !== "独立包装" || unopened(b) <= 0) return b;
  return { ...b, openings: [...b.openings!, at] };
}
// A sealed batch has one common deadline. Opened portions each have their own.
export function portions(g: Item[], sealedOnly = false) {
  const rows = g.flatMap((b) => {
    const sealed = unopened(b);
    return [
      ...(sealed > 0
        ? [{ ...b, remaining: sealed, index: -1, opened_at: undefined }]
        : []),
      ...(sealedOnly
        ? []
        : (b.openings ?? []).map((opened_at, index) => ({
            ...b,
            remaining: 1,
            opened_at,
            index,
          }))),
    ];
  });
  return rows.sort(
    (a, b) =>
      Number(a.index >= 0) - Number(b.index >= 0) ||
      deadline(a).end - deadline(b).end,
  );
}

// The two small leading marks describe all omitted items, never two extra units.
export function stockLine(rows: Item[]) {
  const n = remainingCount(rows);
  let skip = n > 10 ? n - 9 : 0;
  const hidden: Item[] = [],
    shown: Item[] = [];
  for (const row of rows) {
    const omitted = Math.min(skip, row.remaining);
    if (omitted) hidden.push(row);
    skip -= omitted;
    for (let i = omitted; i < row.remaining; i++) shown.push(row);
  }
  return { n, hidden, shown };
}
export function adjustPacks(g: Item[], delta: number, sealedOnly = false) {
  if (
    !Number.isSafeInteger(delta) ||
    !delta ||
    !Number.isSafeInteger(remainingCount(g) + delta)
  )
    return [];
  if (delta > 0) {
    const source = g.find((b) => unopened(b) > 0) ?? g[0];
    return [
      { ...source, remaining: source.remaining + delta, total: undefined },
    ];
  }
  const rows = portions(g, sealedOnly);
  const used = new Map<string, { count: number; opened: Set<number> }>();
  let left = -delta;
  // Consume opened portions first, then sealed batches, earliest deadline first.
  for (const row of rows.sort(
    (a, b) => Number(b.index >= 0) - Number(a.index >= 0),
  )) {
    if (!left) break;
    const from = used.get(row.id) ?? { count: 0, opened: new Set<number>() };
    const take = Math.min(left, row.remaining);
    left -= take;
    from.count += take;
    if (row.index >= 0) from.opened.add(row.index);
    used.set(row.id, from);
  }
  if (left) return [];
  return g.flatMap((b) => {
    const from = used.get(b.id);
    return from
      ? [
          {
            ...b,
            total: undefined,
            remaining: b.remaining - from.count,
            openings: b.openings!.filter((_, i) => !from.opened.has(i)),
          },
        ]
      : [];
  });
}
export function worst(g: Item[], now = Date.now()) {
  const states = g.map((b) => state(b, now));
  return states.includes("expired")
    ? "expired"
    : states.includes("soon")
      ? "soon"
      : states.includes("inspect")
        ? "inspect"
        : "";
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
  // Recreate the example pantry relative to first launch, with fresh IDs.
  const now = Date.now();
  const day = (offset: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + offset);
    return stamp(+d, false);
  };
  const opened = stamp(now - H);
  const item = (name: string, fields: Partial<Item>): Item => ({
    ...fresh(name),
    category: "食材",
    ...fields,
  });
  const expiry = (days: number) => ({
    type: "普通" as const,
    produced: day(-3),
    expires: day(days),
  });
  const loose = (remaining: number) => ({
    mode: "数量" as const,
    total: undefined,
    remaining,
  });
  const checks = (check_interval: number) => ({
    check_interval,
    check_unit: "天" as const,
  });
  const seasoning = (
    name: string,
    location: Item["location"],
    months: number,
    fields: Partial<Item> = {},
  ) =>
    item(name, {
      category: "调味料",
      location,
      type: "普通",
      pack: "未开封",
      produced: day(-30),
      duration: months,
      unit: "月",
      ...fields,
    });
  const openedBottle = { pack: "已开封" as const, opened_at: opened };
  const items: Item[] = [
    item("鸡蛋", { location: "冷藏", ...loose(4), ...expiry(15) }),
    item("鸡蛋", { location: "冷藏", ...loose(6), ...expiry(27) }),
    item("番茄", { remaining: 2, ...checks(3) }),
    item("牛奶", {
      location: "冷藏",
      mode: "独立包装",
      pack: "独立包装",
      total: undefined,
      remaining: 4,
      openings: [opened],
      open_duration: 48,
      open_unit: "小时",
      ...expiry(19),
    }),
    item("牛肉", {
      location: "冷冻",
      pack: "未开封",
      type: "普通",
      produced: day(-70),
      duration: 9,
      unit: "月",
    }),
    item("吐司", { remaining: 1, ...expiry(-4), produced: day(-7) }),
    item("大蒜", { remaining: 2, ...checks(7) }),
    item("土豆", { ...loose(3), ...checks(7) }),
    item("香蕉", {
      ...loose(3),
      ...checks(2),
      recorded_at: stamp(now - 3 * D),
    }),
    item("洋葱", checks(3)),
    item("吐司", {
      location: "冷冻",
      pack: "未开封",
      type: "普通",
      produced: day(-1),
      duration: 1,
      unit: "月",
      open_duration: 3,
      open_unit: "天",
    }),
    item("苹果", { ...loose(5), ...checks(2) }),
    item("橙子", { ...loose(5), ...checks(3) }),
    item("金枪鱼罐头", {
      mode: "独立包装",
      pack: "独立包装",
      total: undefined,
      remaining: 4,
      openings: [],
      open_duration: 48,
      open_unit: "小时",
      type: "普通",
      expires: day(181),
    }),
    item("食盐", { category: "调味料", ...checks(30) }),
    item("生抽", {
      category: "调味料",
      ...openedBottle,
      type: "普通",
      produced: day(-358),
      expires: day(7),
      unit: "年",
    }),
    seasoning("山茶油", "常温", 12, {
      ...openedBottle,
      remaining: 1,
      open_duration: 6,
      open_unit: "月",
    }),
    seasoning("黄油", "冷藏", 6),
    seasoning("番茄酱", "冷藏", 6, {
      ...openedBottle,
      open_duration: 30,
      open_unit: "天",
    }),
    seasoning("蚝油", "冷藏", 6, {
      ...openedBottle,
      open_duration: 3,
      open_unit: "月",
    }),
    seasoning("橄榄油", "常温", 18),
  ];
  return { schema_version: 1, items };
}

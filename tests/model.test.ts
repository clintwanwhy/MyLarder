import test from "node:test";
import assert from "node:assert/strict";
import {
  fresh,
  type Item,
  modeError,
  modeLabel,
  nextCheck,
  resetCheck,
  worst,
  categoryOf,
  groups,
  cards,
  demo,
  schema,
  remainingCount,
  stockLine,
  count,
  deadline,
  stamp,
  state,
  time,
  H,
  D,
  due,
} from "../src/model";
test("first launch has 21 active batches, 20 cards and relative dates", () => {
  const items = schema.parse(demo()).items;
  assert.equal(items.length, 21);
  assert.ok(items.every((b) => b.remaining > 0 && !b.note));
  assert.equal(state(items.find((b) => b.name === "生抽")!), "soon");
  assert.equal(state(items.find((b) => b.name === "香蕉")!), "inspect");
  assert.equal(
    state(items.find((b) => b.name === "吐司" && b.location === "常温")!),
    "expired",
  );
  const g = groups(items);
  assert.equal(g.length, 20);
  assert.equal(cards(items).length, 20);
  assert.equal(cards(items, true).length, 6);
  assert.equal(remainingCount(g[0]), 10);
  assert.deepEqual(
    count(g[0], 4).map((b) => b.remaining),
    [0, 4],
  );
});
test("sealed reserve stays below the opened batch regardless of order", () => {
  const items: Item[] = [
    { ...fresh("生抽"), pack: "未开封" },
    { ...fresh("生抽"), pack: "已开封", opened_at: stamp() },
  ];
  const soy = cards(items).find((c) => c.main[0].name === "生抽")!;
  assert.equal(soy.main[0].pack, "已开封");
  assert.equal(soy.reserve?.[0].pack, "未开封");
  assert.equal(cards(items, true).length, 1);
  assert.equal(groups(items).length, 2);
});
test("legacy categories, overrides and separate inventory", () => {
  const soy = fresh("生抽");
  assert.equal(categoryOf(soy), "调味料");
  assert.equal(categoryOf(fresh("食盐")), "调味料");
  assert.equal(categoryOf(fresh("大蒜")), "食材");
  const manual = { ...fresh("生抽"), category: "食材" as const };
  assert.equal(categoryOf(manual), "食材");
  assert.equal(cards([soy, manual]).length, 2);
});
test("short shelf window, 12h minimum and rounded 15%", () => {
  for (const [hours, expected] of [
    [6, 12],
    [72, 12],
    [120, 18],
    [168, 26],
  ]) {
    const b = {
      ...fresh("奶"),
      type: "普通" as const,
      produced: stamp(),
      unit: "小时" as const,
      duration: hours,
    };
    const { end, near } = deadline(b);
    assert.equal(end - near, H * expected);
    assert.equal(state(b, end - 1), "soon");
    assert.equal(state(b, end), "expired");
  }
});
test("ordinary days and inclusive end date", () => {
  const b = {
    ...fresh("油"),
    type: "普通" as const,
    produced: "2026-01-01",
    expires: "2027-01-01",
  };
  assert.equal(deadline(b).end - deadline(b).near, 55 * D);
  assert.equal(state(b, time("2027-01-01T23:59")), "soon");
  assert.equal(state(b, time("2027-01-02")), "expired");
  assert.equal(
    due({
      ...b,
      produced: "2028-01-31",
      expires: undefined,
      unit: "月",
      duration: 1,
    }),
    "2028.02.29",
  );
});
test("estimated and after opening dates", () => {
  const b = {
    ...fresh("油"),
    type: "普通" as const,
    recorded_at: "2026-01-01",
    expires: "2026-01-21",
  };
  assert.equal(deadline(b).end - deadline(b).near, 3 * D);
  assert.equal(
    deadline({ ...b, opened_at: "2026-01-02T12:00", open_duration: 2 }).end,
    time("2026-01-04T12:00"),
  );
  assert.equal(
    deadline({ ...b, opened_at: "2026-01-02T12:00", open_duration: 30 }).end,
    deadline(b).end,
  );
  assert.equal(state(fresh("糖")), "");
});
test("reject corrupt records", () => {
  const b = fresh("油");
  for (const items of [
    [b, b],
    [{ ...b, remaining: 4 }],
    [{ ...b, expires: "2027-02-30" }],
    [{ ...b, pack: "已开封" }],
  ])
    assert.equal(schema.safeParse({ schema_version: 1, items }).success, false);
});
test("单位决定临期下限或上限，天数不封顶", () => {
  for (const [unit, duration, window] of [
    ["小时", 24, 12 * H],
    ["小时", 120, 18 * H],
    ["天", 2, D],
    ["天", 365, 55 * D],
    ["月", 1, 5 * D],
    ["月", 12, 30 * D],
    ["年", 2, 30 * D],
  ] as const) {
    const b = {
      ...fresh("测试"),
      type: "普通" as const,
      produced: "2026-01-01",
      duration,
      unit,
    };
    const { end, near } = deadline(b);
    assert.equal(end - near, window);
    assert.equal(state(b, near - 1), "");
    assert.equal(state(b, near), "soon");
    assert.equal(state(b, end), "expired");
  }
});
test("旧短保保留时间和时长单位，保存时转为普通", () => {
  const old = {
    ...fresh("奶"),
    type: "短保",
    produced: "2026-01-01T12:00",
    expires: "2026-01-04T12:00",
  };
  const [a, b, c] = schema.parse({
    schema_version: 1,
    items: [
      old,
      { ...old, id: "2", expires: undefined, duration: 3 },
      { ...old, id: "3", expires: undefined, duration: 48, unit: "小时" },
    ],
  }).items;
  assert.equal(a.type, "普通");
  assert.equal(a.unit, "小时");
  assert.equal(due(a), "2026.01.04 12:00");
  assert.equal(deadline(a).end - deadline(a).near, 12 * H);
  assert.equal(deadline(b).end, deadline(a).end);
  assert.equal(b.unit, "天");
  assert.equal(due(c), "2026.01.03 12:00");
});
test("普通包装按实际生效的开封期限单位计算", () => {
  const b = {
    ...fresh("牛奶"),
    type: "普通" as const,
    unit: "小时" as const,
    produced: "2026-01-01T10:00",
    duration: 120,
    opened_at: "2026-01-01T11:00",
    open_duration: 2,
    open_unit: "天" as const,
  };
  const { end, near } = deadline(b);
  assert.equal(end - near, D);
  assert.equal(due(b), "2026.01.03 11:00");
});
test("检查周期从录入或实际检查时间起算，支持提前和延后", () => {
  const b = {
    ...fresh("苹果"),
    recorded_at: "2028-01-31T08:00",
    check_interval: 1,
    check_unit: "月" as const,
  };
  const end = time("2028-02-29T08:00");
  assert.equal(nextCheck(b), end);
  assert.equal(state(b, end - 1), "");
  assert.equal(state(b, end), "inspect");
  assert.equal(worst([b], end), "inspect");
  assert.equal(
    nextCheck({ ...b, checked_at: "2028-02-01T10:00" }),
    time("2028-03-01T10:00"),
  );
  assert.equal(
    nextCheck({ ...b, checked_at: "2028-03-02T10:00" }),
    time("2028-04-02T10:00"),
  );
  assert.equal(nextCheck({ ...b, check_unit: "年" }), time("2029-01-31T08:00"));
  assert.equal(nextCheck({ ...b, remaining: 0 }), Infinity);
  assert.equal(nextCheck({ ...b, check_interval: undefined }), Infinity);
});
test("只有实际改动余量才刷新检查，保留显式检查时间", () => {
  const b = {
    ...fresh("梨"),
    check_interval: 3,
    recorded_at: "2026-12-01T08:00",
  };
  const at = "2026-12-02T10:00";
  assert.equal(
    resetCheck(b, { ...b, note: "新备注" }, at).checked_at,
    undefined,
  );
  const c = resetCheck(b, { ...b, remaining: 2 }, at);
  assert.equal(nextCheck(c), time("2026-12-05T10:00"));
  assert.equal(resetCheck(b, c).checked_at, at);
  assert.equal(
    nextCheck({ ...c, check_unit: "小时" }),
    time("2026-12-02T13:00"),
  );
  assert.equal(
    state({ ...b, opened_at: at, open_duration: 1 }, time("2026-12-10")),
    "expired",
  );
  for (const n of [0, -1, 1.5])
    assert.equal(
      schema.safeParse({
        schema_version: 1,
        items: [{ ...b, check_interval: n }],
      }).success,
      false,
    );
});
test("库存模式锁定，允许删掉旧批次再录入，旧包装数据可读", () => {
  const b = fresh("牛奶"),
    loose = { ...b, mode: "数量" as const };
  assert.equal(modeLabel(loose.mode), "散装数目");
  assert.match(modeError([b], [loose])!, /锁定/);
  const other = { ...loose, id: "2" };
  assert.match(modeError([b], [b, other])!, /其他库存模式/);
  assert.equal(modeError([b], [other]), undefined);
  assert.equal(modeError([b], [b, { ...other, location: "冷藏" }]), undefined);
  assert.equal(
    modeError([b], [b, { ...b, id: "2", pack: "未开封" }]),
    undefined,
  );
  const old = {
    ...other,
    pack: "已开封" as const,
    opened_at: "2026-12-30T12:00",
  };
  assert.match(modeError([], [old])!, /散装数目/);
  assert.equal(modeError([old], [{ ...old, remaining: 1 }]), undefined);
  assert.deepEqual(schema.parse({ schema_version: 1, items: [old] }).items, [
    old,
  ]);
});
test("设置检查周期的苹果可以用完，归零后停止提醒且不伪造检查时间", () => {
  const apple = {
    ...fresh("苹果"),
    check_interval: 3,
    recorded_at: "2024-01-01T10:00",
  };
  for (const checked_at of [undefined, stamp()]) {
    const b = { ...apple, checked_at };
    const empty = schema.parse({
      schema_version: 1,
      items: [{ ...b, remaining: 0 }],
    }).items[0];
    assert.equal(nextCheck(empty), Infinity);
    assert.equal(state(empty), "");
    assert.equal(
      resetCheck(b, empty, "2030-01-01T12:00").checked_at,
      checked_at,
    );
    assert.equal(cards([empty]).length, 0);
  }
});
test("散装单行等距，超过十个统一隐藏左侧，旧上限不再限制增减", () => {
  const a = { ...fresh("土豆"), mode: "数量" as const, total: 2, remaining: 2 };
  const b = { ...a, id: "b", total: 20, remaining: 12 };
  for (const n of [1, 9, 10, 11, 20, 21, 30, 1000000]) {
    const updated = count([a, b], n);
    assert.equal(
      schema.safeParse({ schema_version: 1, items: updated }).success,
      true,
    );
    assert.equal(modeError([a, b], updated), undefined);
    const line = stockLine(updated);
    assert.equal(line.n, n);
    assert.equal(line.shown.length, n > 10 ? 9 : n);
    assert.equal(line.hidden.length > 0, n > 10);
  }
  assert.deepEqual(count([a, b], -1), []);
  assert.deepEqual(count([a, b], 1.5), []);
});
test("演示食品名称统一，储存位置决定分卡", () => {
  const items = demo().items;
  assert.ok(items.every((b) => !b.name.startsWith(b.location)));
  const same = items.filter((b) => b.name === "吐司");
  assert.equal(cards(same).length, 2);
  assert.ok(same.some((b) => b.location === "冷冻"));
  const toast = fresh("吐司");
  const frozen = { ...fresh("吐司"), location: "冷冻" as const };
  const sealed = {
    ...fresh("吐司"),
    location: "冷冻" as const,
    pack: "未开封" as const,
  };
  const grouped = cards([
    toast,
    { ...fresh("吐司"), location: "冷藏" },
    frozen,
    sealed,
  ]);
  assert.equal(grouped.length, 3);
  assert.equal(grouped[2].reserve?.[0].id, sealed.id);
});

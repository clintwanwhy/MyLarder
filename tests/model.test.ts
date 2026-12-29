import test from "node:test";
import assert from "node:assert/strict";
import {
  fresh,
  nextCheck,
  resetCheck,
  worst,
  categoryOf,
  groups,
  cards,
  demo,
  schema,
  stats,
  count,
  deadline,
  stamp,
  state,
  time,
  H,
  D,
  due,
} from "../src/model";
test("22 batches, 20 cards; first expiry first", () => {
  const items = schema.parse(demo()).items;
  const g = groups(items);
  assert.equal(g.length, 21);
  assert.equal(cards(items).length, 20);
  const soy = cards([...items].reverse()).find(
    (c) => c.main[0].name === "生抽",
  )!;
  assert.equal(soy.main[0].pack, "已开封");
  assert.equal(soy.reserve?.[0].pack, "未开封");
  assert.equal(cards(items, true).length, 5);
  assert.deepEqual(stats(g[0]), { n: 8, max: 12, level: 2 });
  assert.deepEqual(
    count(g[0], 4).map((b) => b.remaining),
    [0, 4],
  );
  assert.equal(g.filter((b) => b[0].name === "生抽").length, 2);
  assert.equal(g.filter((b) => b[0].pack === "未开封").length, 5);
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

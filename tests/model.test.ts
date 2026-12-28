import test from "node:test";
import assert from "node:assert/strict";
import {
  fresh,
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
  assert.equal(soy.reserve?.pack, "未开封");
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
      type: "短保" as const,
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
  assert.equal(deadline(b).end - deadline(b).near, 30 * D);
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

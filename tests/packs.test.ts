import test from "node:test";
import assert from "node:assert/strict";
import {
  Item,
  H,
  fresh,
  openOne,
  portions,
  unopened,
  adjustPacks,
  cards,
  stockLine,
  remainingCount,
  worst,
  deadline,
  state,
  time,
  schema,
} from "../src/model";
const t = "2026-12-28T08:00",
  later = "2026-12-28T12:00";
function pack(n = 15): Item {
  return {
    ...fresh("意面酱"),
    mode: "独立包装",
    pack: "独立包装",
    total: 20,
    remaining: n,
    openings: [],
    open_duration: 3,
    open_unit: "天",
  };
}
test("开封只改变实心与空心比例，筛选仅扣未开封", () => {
  const b = openOne(openOne(pack(), later), t);
  assert.equal(b.remaining, 15);
  assert.equal(unopened(b), 13);
  assert.equal(remainingCount(portions([b], true)), 13);
  assert.deepEqual(
    portions([b])
      .slice(-2)
      .map((u) => u.opened_at),
    [t, later],
  );
  assert.deepEqual(adjustPacks([b], -1)[0].openings, [later]);
  assert.equal(adjustPacks([b], -1, true)[0].remaining, 14);
  assert.deepEqual(adjustPacks([b], -1, true)[0].openings, [later, t]);
  assert.equal(unopened(adjustPacks([b], 1)[0]), 14);
  assert.equal(cards([openOne(pack(1), t)], true).length, 0);
});
test("每份按开封时间计算短保，最少提前12小时，不超过原截止", () => {
  const b = openOne(pack(), t);
  const opened = portions([b]).at(-1)!;
  const d = deadline(opened);
  assert.equal(d.end, time(t) + 72 * H);
  assert.equal(d.end - d.near, 12 * H);
  assert.equal(state(opened, d.near - 1), "");
  assert.equal(state(opened, d.near), "soon");
  assert.equal(state(opened, d.end), "expired");
  assert.equal(state(portions([b])[0], d.end), "");
  const long = deadline({ ...opened, open_duration: 5 });
  assert.equal(long.end - long.near, 18 * H);
  assert.equal(
    deadline({ ...opened, type: "普通", expires: later }).end,
    time(later),
  );
  assert.equal(deadline({ ...opened, open_duration: undefined }).end, Infinity);
});
test("多批次优先扣最早到期的已开封份", () => {
  const a = openOne(pack(3), t),
    b = openOne({ ...pack(2), open_duration: 1 }, later);
  assert.deepEqual(
    adjustPacks([a, b], -1).map((i) => i.id),
    [b.id],
  );
  assert.equal(cards([a, b]).length, 1);
});
test("独立包装取消数量上限并保留日期校验", () => {
  const ok = (...items: Item[]) =>
    schema.safeParse({ schema_version: 1, items }).success;
  assert.ok(ok(pack(24), pack(100)));
  assert.ok(ok({ ...pack(30), total: undefined, openings: Array(30).fill(t) }));
  assert.ok(!ok({ ...pack(1), openings: [t, t] }));
  assert.ok(!ok({ ...pack(), openings: ["2026-12-28"] }));
  assert.equal(adjustPacks([pack(20)], 1)[0].remaining, 21);
  assert.equal(adjustPacks([pack(1000000)], -999999)[0].remaining, 1);
});
test("显示右侧已开封份，未开封筛选按实际数量决定是否省略", () => {
  for (const n of [10, 11, 12, 24, 50000]) {
    const b = { ...pack(n), openings: [t, t, later] };
    const line = stockLine(portions([b]));
    assert.equal(line.n, n);
    assert.equal(line.shown.length, n > 10 ? 9 : n);
    assert.equal(line.shown.filter((u) => u.opened_at).length, 3);
    const filtered = stockLine(portions([b], true));
    assert.equal(filtered.n, n - 3);
    assert.equal(filtered.hidden.length > 0, n - 3 > 10);
  }
  const all = { ...pack(25), openings: Array(25).fill(t) };
  const marks = stockLine(portions([all]));
  assert.equal(marks.shown.filter((u) => u.opened_at).length, 9);
  assert.equal(marks.hidden.length, 16);
  assert.equal(adjustPacks([all], -17)[0].openings?.length, 8);
});
test("隐藏部分的状态独立计算，过期优先于临期和待检查", () => {
  const at = time(t);
  const due = { ...pack(1), recorded_at: "2026-11-01", check_interval: 2 };
  const soon = { ...pack(1), type: "短保" as const, expires: later };
  const expired = { ...soon, id: "expired", expires: t };
  for (const [b, status] of [
    [due, "inspect"],
    [soon, "soon"],
    [expired, "expired"],
  ] as const) {
    const line = stockLine([b, pack(10)]);
    assert.equal(worst(line.hidden, at), status);
    assert.equal(worst(line.shown, at), "");
  }
  assert.equal(
    worst(stockLine([due, soon, expired, pack(10)]).hidden, at),
    "expired",
  );
});

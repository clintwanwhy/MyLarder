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
  splitRows,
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
  assert.equal(portions([b], true).length, 13);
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
test("合计上限和时间校验", () => {
  const ok = (...items: Item[]) =>
    schema.safeParse({ schema_version: 1, items }).success;
  assert.ok(ok(pack(20)));
  assert.ok(!ok(pack(21)));
  assert.ok(!ok(pack(), pack(6)));
  assert.ok(!ok({ ...pack(1), openings: [t, t] }));
  assert.ok(!ok({ ...pack(), openings: ["2026-12-28"] }));
  assert.deepEqual(adjustPacks([pack(20)], 1), []);
});
test("十份以内单行，超出后均分", () => {
  for (const n of [1, 10, 11, 15, 20])
    assert.deepEqual(
      splitRows(portions([pack(n)])).map((r) => r.length),
      n <= 10 ? [n] : [Math.ceil(n / 2), Math.floor(n / 2)],
    );
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { glide, motion } from "../src/scroll";
test("glide accelerates, coasts and decelerates without crossing an interior target", () => {
  const at = (t: number) => glide(0, 0, 120, t);
  assert.ok(at(16).speed < at(48).speed);
  assert.ok(at(100).speed > at(200).speed);
  assert.ok(at(480).x > 113.9 && at(480).x < 114.2);
  assert.ok(at(1000).x > 119.9 && at(1000).x <= 120);
  assert.ok(glide(at(50).x, at(50).speed, 240, 50).x > at(100).x);
});
test("approved v0.1.5 preset", () => {
  assert.deepEqual(motion, {
    distance: 195,
    start: 0,
    glideMs: 480,
    boost: 75,
    edge: 48,
  });
});
test("60, 120 and 144 Hz produce equal travel over 250ms", () => {
  const ref = glide(0, 0, 280, 250);
  for (const hz of [60, 120, 144]) {
    let s = { x: 0, speed: 0 };
    for (let i = 0; i < hz / 4; i++) s = glide(s.x, s.speed, 280, 1000 / hz);
    assert.ok(Math.abs(ref.x - s.x) < 1e-6);
  }
});

export const motion = Object.freeze({
  distance: 195,
  start: 0,
  glideMs: 480,
  boost: 75,
  edge: 48,
});
// Keep the v0.1.5 tuning calibration: ~95% travel at the selected time.
const rate = (0.022 * 216) / motion.glideMs;
// Exact critically damped spring step. Use milliseconds, not a fixed frame count.
export function glide(x: number, speed: number, target: number, ms: number) {
  const offset = x - target;
  const slope = speed + rate * offset;
  const decay = Math.exp(-rate * ms);
  return {
    x: target + (offset + slope * ms) * decay,
    speed: (speed - rate * slope * ms) * decay,
  };
}

export function wheelMotion(grid: HTMLElement) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  let frame = 0,
    last = 0,
    x = 0,
    speed = 0,
    target = 0,
    direction = 0,
    previousWheel = -Infinity;
  const limit = () => Math.max(0, grid.scrollWidth - grid.clientWidth);
  const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    grid.style.translate = "";
  }
  function draw(now: number) {
    const max = limit();
    if (!max || reduce.matches) {
      grid.scrollLeft = clamp(target, max);
      stop();
      return;
    }
    const dt = Math.max(0, now - last);
    last = Math.max(last, now);
    const next = glide(x, speed, target, dt);
    x = next.x;
    speed = next.speed;
    const pos = clamp(x, max);
    grid.scrollLeft = pos;
    // Limit overshoot independently of wheel distance.
    if (x !== pos) {
      const { edge } = motion;
      grid.style.translate = edge
        ? edge * Math.tanh((pos - x) / edge) + "px"
        : "";
      target = pos;
    } else grid.style.translate = "";
    if (
      Math.abs(target - x) < 0.15 &&
      Math.abs(speed) < 0.004 &&
      target === clamp(target, max)
    ) {
      grid.scrollLeft = target;
      stop();
    } else frame = requestAnimationFrame(draw);
  }
  function wheel(e: WheelEvent) {
    // Let native horizontal trackpad scrolling keep its own momentum.
    if (e.ctrlKey || !e.deltaY || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) {
      stop();
      return;
    }
    e.preventDefault();
    const max = limit();
    if (!max) return;
    const unit =
      e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? grid.clientWidth : 1;
    const delta = (e.deltaY * unit * motion.distance) / 100;
    if (reduce.matches) {
      stop();
      grid.scrollLeft += delta;
      return;
    }
    const restart = !frame || Math.sign(delta) !== direction;
    if (restart) {
      x = target = grid.scrollLeft;
      speed = 0;
      last = performance.now();
      direction = Math.sign(delta);
    }
    // Carry the pending distance forward on consecutive notches, never on reversal.
    const cadence = restart
      ? 0
      : Math.max(0, 1 - (e.timeStamp - previousWheel) / 180);
    previousWheel = e.timeStamp;
    const extra = (motion.edge * 26) / 16;
    target = Math.min(
      max + extra,
      Math.max(-extra, target + delta * (1 + (cadence * motion.boost) / 100)),
    );
    if (restart) speed = ((target - x) * rate * motion.start) / 100;
    if (!frame) frame = requestAnimationFrame(draw);
  }
  grid.addEventListener("wheel", wheel, { passive: false });
  grid.addEventListener("pointerdown", stop, true);
  window.addEventListener("blur", stop);
  return () => {
    stop();
    grid.removeEventListener("wheel", wheel);
    grid.removeEventListener("pointerdown", stop, true);
    window.removeEventListener("blur", stop);
  };
}

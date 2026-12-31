import { chromium } from "playwright";
import { preview } from "vite";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
const index = JSON.parse(
  await readFile("public/illustrations/index.json", "utf8"),
);
const out = ".tools/gallery-review";
await mkdir(out, { recursive: true });
const server = await preview({ preview: { host: "127.0.0.1", port: 4181 } });
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.addInitScript((names) => {
    const items = names.map((name) => ({
      id: crypto.randomUUID(),
      name,
      category: "食材",
      location: "冷藏",
      mode: "余量",
      pack: "已开封",
      opened_at: "2026-12-30T12:00",
      remaining: 2,
      total: 3,
      type: "无明确日期",
      recorded_at: "2026-12-30T12:00",
    }));
    localStorage.setItem(
      "inventory.json",
      JSON.stringify({ schema_version: 1, items }),
    );
  }, Object.keys(index));
  await page.goto(server.resolvedUrls.local[0]);
  await page.locator("article .art img").first().waitFor();
  assert.equal(
    await page.locator("article .art img").count(),
    Object.keys(index).length,
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      [...document.querySelectorAll("article img")].map((i) => {
        i.loading = "eager";
        return i.decode();
      }),
    );
  });
  const results = {};
  for (const [width, height] of [
    [760, 560],
    [1920, 1080],
    [1152, 740],
  ]) {
    await page.setViewportSize({ width, height });
    const rows = await page.evaluate(() => {
      const cv = document.createElement("canvas"),
        ctx = cv.getContext("2d", { willReadFrequently: true });
      return Array.from(document.querySelectorAll("article"), (a) => {
        const img = a.querySelector(".art img"),
          title = a.querySelector("strong"),
          box = a.getBoundingClientRect(),
          r = img.getBoundingClientRect();
        cv.width = Math.ceil(box.width);
        cv.height = Math.ceil(box.height);
        const angle = parseFloat(getComputedStyle(img).rotate) || 0;
        const radians = (angle * Math.PI) / 180;
        // Recover the square's side before rotation from its screen bounds.
        const side =
          r.width / (Math.abs(Math.sin(radians)) + Math.abs(Math.cos(radians)));
        ctx.translate(
          r.left - box.left + r.width / 2,
          r.top - box.top + r.height / 2,
        );
        ctx.rotate(radians);
        ctx.drawImage(img, -side / 2, -side / 2, side, side);
        const data = ctx.getImageData(0, 0, cv.width, cv.height).data;
        let mass = 0,
          moment = 0,
          top = cv.height,
          base = 0;
        for (let y = 0; y < cv.height; y++) {
          let count = 0;
          for (let x = 0; x < cv.width; x++)
            if (data[(y * cv.width + x) * 4 + 3] > 90) count++;
          if (count > 2) {
            top = Math.min(top, y);
            base = y;
            mass += count;
            moment += y * count;
          }
        }
        // A zero-height inline box sits at the title's actual baseline.
        const marker = document.createElement("span");
        marker.style.display = "inline-block";
        title.append(marker);
        ctx.font = getComputedStyle(title).font;
        const textTop =
          marker.getBoundingClientRect().top -
          box.top -
          ctx.measureText(title.textContent).actualBoundingBoxAscent;
        marker.remove();
        const marks = a.querySelector(".marks").getBoundingClientRect();
        let nearIcons = false;
        for (let y = top; y < marks.bottom - box.top; y++)
          for (
            let x = Math.floor(marks.left - box.left);
            x < marks.right - box.left;
            x++
          )
            if (data[(y * cv.width + x) * 4 + 3] > 90) nearIcons = true;
        return {
          name: title.textContent,
          gap: Math.round(textTop - base - 1),
          center: Math.round(moment / mass),
          top,
          base,
          nearIcons,
        };
      });
    });
    results[width] = rows;
    for (const row of rows)
      assert.ok(row.gap > 0 && row.top > 0, JSON.stringify(row));
  }
  await writeFile(out + "/positions.json", JSON.stringify(results, null, 2));
  console.table(results[1152]);
  // Preserve the measured card dimensions when arranging the full contact sheet.
  await page.evaluate(() => {
    const cards = [...document.querySelectorAll("article")];
    const { width, height } = cards[0].getBoundingClientRect();
    document.body.replaceChildren(...cards);
    Object.assign(document.body.style, {
      display: "grid",
      gridTemplateColumns: "repeat(5," + width + "px)",
      gridAutoRows: height + "px",
      gap: "1.65vh 1.05vw",
      background: "#f7f5ed",
      padding: "1.65vw",
      overflow: "visible",
    });
  });
  await page.screenshot({ path: out + "/icons.png", fullPage: true });
  await page.addStyleTag({ content: ".marks{visibility:hidden}" });
  await page.screenshot({ path: out + "/cards.png", fullPage: true });
} finally {
  await browser.close();
  await server.close();
}

import { chromium } from "playwright";
import { preview } from "vite";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
await mkdir(".tools", { recursive: true });
const server = await preview({ preview: { host: "127.0.0.1", port: 4181 } });
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 1152, height: 740 },
  });
  page.setDefaultTimeout(3500);
  page.on("pageerror", console.error);
  await page.goto(server.resolvedUrls.local[0]);
  const cards = page.locator("article");
  await cards.first().waitFor();
  assert.equal(await cards.count(), 18);
  const click = (text) => page.getByText(text, { exact: true }).first().click();
  await page.locator(".notice").click();
  await page.screenshot({ path: ".tools/preview.png" });
  await page.getByLabel("设置").click();
  assert.equal(await page.getByText("滚动调节").count(), 0);
  await page.keyboard.press("Escape");
  const soy = cards.filter({ hasText: "生抽" });
  assert.equal(await soy.count(), 0);
  await click("调味料");
  assert.deepEqual(await cards.locator("strong").allTextContents(), [
    "生抽",
    "食盐",
  ]);
  await page.mouse.move(500, 50);
  await page.screenshot({ path: ".tools/seasonings.png" });
  await click("冷冻");
  assert.equal(await cards.count(), 0);
  await click("全部");
  assert.equal(await soy.count(), 1);
  assert.equal(await soy.locator(".reserve.soon").count(), 1);
  assert.equal(await soy.locator(".bars .full").count(), 1);
  assert.equal(await soy.getAttribute("class"), "");
  await soy.locator(".reserve").click();
  await page
    .locator("aside")
    .getByRole("button", { name: "未开封", exact: true, pressed: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await click("调味料");
  await page.mouse.move(456, 333);
  const grid = page.locator(".grid");
  const offset = () => grid.evaluate((el) => el.scrollLeft);
  const wheel = async (dy) =>
    grid.evaluate((el, deltaY) => {
      el.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
    }, dy);
  await wheel(100);
  await page.waitForFunction(
    () => document.querySelector(".grid").scrollLeft === 195,
  );
  await grid.evaluate((el) =>
    el.dispatchEvent(new PointerEvent("pointerdown")),
  );
  await grid.evaluate((el) => (el.scrollLeft = 0));
  await wheel(120);
  await page.waitForFunction(
    () => document.querySelector(".grid").scrollLeft > 5,
  );
  assert.ok((await offset()) < 120);
  await wheel(120);
  await page.waitForFunction(
    () => document.querySelector(".grid").scrollLeft > 125,
  );
  await wheel(-80);
  const turn = await offset();
  await page.waitForTimeout(100);
  assert.ok((await offset()) < turn);
  await page.mouse.down();
  const stopped = await offset();
  await page.waitForTimeout(120);
  assert.equal(await offset(), stopped);
  await page.mouse.move(12, 110);
  await page.mouse.up();
  await page.keyboard.press("Escape");
  await page.mouse.move(456, 333);
  await page.mouse.wheel(0, 2000);
  await page.waitForFunction(() => {
    const el = document.querySelector(".grid");
    return (
      !el.style.translate && el.scrollLeft === el.scrollWidth - el.clientWidth
    );
  });
  assert.ok((await cards.last().boundingBox()).x < 1152);
  await page.mouse.wheel(0, -2000);
  await page.waitForFunction(() => {
    const el = document.querySelector(".grid");
    return !el.style.translate && el.scrollLeft === 0;
  });
  assert.ok((await cards.first().boundingBox()).x > 0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await wheel(120);
  assert.equal(await offset(), 234);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await wheel(180);
  await click("未开封");
  assert.equal(await cards.count(), 4);
  await click("调味料");
  assert.equal(await cards.count(), 1);
  assert.equal(await soy.getAttribute("class"), "soon");
  await soy.locator(".sealed-bar.soon").waitFor();
  await page.mouse.move(500, 50);
  await page.waitForTimeout(200);
  await page.screenshot({ path: ".tools/filtered.png" });
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    const b = s.items.find((b) => b.name === "生抽" && b.pack === "未开封");
    b.expires = b.produced;
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await soy.locator(".sealed-bar.expired").waitFor();
  assert.equal(await soy.getAttribute("class"), "expired");
  await page.screenshot({ path: ".tools/expired.png" });
  await click("未开封");
  await soy.locator(".reserve.expired").waitFor();
  assert.equal(await soy.getAttribute("class"), "");
  await page.getByLabel("添加食品").click();
  await page
    .locator("aside")
    .getByRole("button", { name: "调味料", pressed: true })
    .waitFor();
  await page.keyboard.press("Escape");
  await click("调味料");
  await click("调味料");
  await click("生抽");
  await page
    .locator("aside")
    .getByRole("button", { name: "食材", exact: true })
    .click();
  await click("完成");
  assert.equal(await soy.count(), 0);
  await click("调味料");
  assert.equal(await soy.locator(".reserve.expired").count(), 1);
  await click("生抽");
  await page
    .locator("aside")
    .getByRole("button", { name: "调味料", exact: true })
    .click();
  await click("完成");
  assert.equal(await soy.count(), 0);
  const egg = cards.first();
  await egg.locator(".gauge").hover();
  const input = egg.locator("input");
  assert.equal(await input.inputValue(), "8");
  await input.fill("4");
  await input.press("Enter");
  assert.equal(await input.inputValue(), "4");
  const milk = cards.nth(2);
  await milk.locator(".bars button").first().dblclick();
  await click("撤销");
  assert.equal(await milk.locator(".full").count(), 2);
  await click("牛奶");
  await page.waitForTimeout(300);
  await page.screenshot({ path: ".tools/detail.png" });
  await page.keyboard.press("Escape");
  await page.getByLabel("添加食品").click();
  await page.getByPlaceholder("食品名称").fill("香菜");
  await click("添加");
  assert.equal(await cards.count(), 19);
  await page.waitForTimeout(550);
  await page.reload();
  await cards.first().waitFor();
  assert.equal(await cards.count(), 19);
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    s.items[1].name = "鸭蛋";
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await page.getByText("鸭蛋").waitFor();
  await page.evaluate(() => localStorage.setItem("inventory.json", "{"));
  await page.getByText(/同步暂停/).waitFor();
  assert.equal(await cards.count(), 19);
  const settings = await browser.newPage({
    viewport: { width: 1152, height: 740 },
  });
  settings.setDefaultTimeout(4000);
  await settings.addInitScript(() => {
    window.isTauri = true;
    let path = "C:/MyLarder";
    const data = '{"schema_version":1,"items":[]}';
    window.__TAURI_INTERNALS__ = {
      invoke: async (cmd, args) => {
        if (cmd === "read") return data;
        if (cmd === "data_directory") return path;
        if (cmd === "choose_directory") return "D:/厨房/MyLarder";
        if (cmd === "move_database") {
          if (args.expected !== data || args.target !== "D:/厨房/MyLarder")
            throw Error("bad input");
          path = args.target;
          return true;
        }
        return false;
      },
    };
  });
  await settings.goto(server.resolvedUrls.local[0]);
  await settings.getByLabel("设置").click();
  await settings.getByText("C:/MyLarder").waitFor();
  await settings.getByText("更改目录").click();
  await settings.getByText("取消").click();
  await settings.getByText("更改目录").click();
  await settings.waitForTimeout(250);
  await settings.screenshot({ path: ".tools/directory.png" });
  await settings.getByText("确认迁移").click();
  await settings.getByText(/迁移完成/).waitFor();
  assert.equal(
    await settings.locator(".path").textContent(),
    "D:/厨房/MyLarder",
  );
  console.log("UI checks passed");
} finally {
  await browser.close();
  server.httpServer.close();
}

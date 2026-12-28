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
  assert.equal(await cards.count(), 20);
  const click = (text) => page.getByText(text, { exact: true }).first().click();
  await page.locator(".notice").click();
  await page.screenshot({ path: ".tools/preview.png" });
  const soy = cards.filter({ hasText: "生抽" });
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
  await page.mouse.move(456, 333);
  await page.mouse.wheel(0, 2000);
  await page.waitForTimeout(250);
  assert.ok((await cards.last().boundingBox()).x < 1152);
  await page.mouse.wheel(0, -2000);
  await page.waitForTimeout(250);
  assert.ok((await cards.first().boundingBox()).x > 0);
  await click("未开封");
  assert.equal(await cards.count(), 5);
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
  assert.equal(await cards.count(), 21);
  await page.waitForTimeout(550);
  await page.reload();
  await cards.first().waitFor();
  assert.equal(await cards.count(), 21);
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    s.items[1].name = "鸭蛋";
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await page.getByText("鸭蛋").waitFor();
  await page.evaluate(() => localStorage.setItem("inventory.json", "{"));
  await page.getByText(/同步暂停/).waitFor();
  assert.equal(await cards.count(), 21);
  console.log("UI checks passed");
} finally {
  await browser.close();
  server.httpServer.close();
}

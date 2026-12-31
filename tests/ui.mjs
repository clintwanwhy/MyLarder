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
  const click = (text) => page.getByText(text, { exact: true }).first().click();
  assert.equal(await cards.count(), 13);
  const sample = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("inventory.json")),
  );
  assert.equal(sample.items.length, 21);
  await click("调味料");
  await click("未开封");
  await page.getByLabel("设置").click();
  await click("清空全部库存");
  await click("取消");
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("inventory.json")),
    ),
    sample,
  );
  await click("清空全部库存");
  await page.evaluate(() => {
    const data = JSON.parse(localStorage.getItem("inventory.json"));
    data.items[0].remaining = 0;
    localStorage.setItem("inventory.json", JSON.stringify(data));
  });
  await click("确认清空");
  await page.getByText(/库存已变更/).waitFor();
  await page.waitForFunction(
    () => document.querySelectorAll("article").length === 2,
  );
  await page.waitForTimeout(500);
  await click("清空全部库存");
  await page.getByText(/将清空全部 21 条/).waitFor();
  await click("确认清空");
  await page.getByText("库存已清空。").waitFor();
  assert.deepEqual(
    await page.evaluate(() =>
      JSON.parse(localStorage.getItem("inventory.json")),
    ),
    { schema_version: 1, items: [] },
  );
  await page.keyboard.press("Escape");
  await page.getByText("全部食材").waitFor();
  await page.reload();
  await page.getByText("这里还没有食品").waitFor();
  await page.getByLabel("设置").click();
  assert.ok(await page.getByText("清空全部库存").isDisabled());

  // Exercise scrolling and two-level reserves independently of the first-run sample.
  await page.evaluate(({ items }) => {
    const foods = items.filter(
      (b) => b.category === "食材" && b.name !== "牛奶",
    );
    const soy = items.find((b) => b.name === "生抽");
    const salt = items.find((b) => b.name === "食盐");
    const reserve = { ...soy, pack: "未开封", opened_at: undefined };
    const milk = {
      ...soy,
      id: "milk",
      name: "牛奶",
      category: "食材",
      location: "冷藏",
      remaining: 2,
      unit: "小时",
      produced: soy.opened_at,
      expires: soy.expires + "T12:00",
    };
    foods.splice(3, 0, milk, {
      ...milk,
      id: "reserve",
      pack: "未开封",
      remaining: 3,
      opened_at: undefined,
    });
    for (const name of ["西兰花", "柠檬", "胡萝卜", "梨", "草莓"])
      foods.push({ ...salt, name, id: name, category: "食材" });
    foods.push(
      {
        ...soy,
        id: "opened",
        remaining: 1,
        produced: "2025-01-01",
        expires: "2099-01-01",
      },
      reserve,
      salt,
    );
    localStorage.setItem(
      "inventory.json",
      JSON.stringify({ schema_version: 1, items: foods }),
    );
  }, sample);
  await page.reload();
  await cards.first().waitFor();
  assert.equal(await cards.count(), 18);
  await page.getByLabel("关闭检查提醒").click();
  const toastCards = cards.filter({ hasText: "吐司" });
  assert.deepEqual(await toastCards.locator("strong").allTextContents(), [
    "吐司",
    "吐司",
  ]);
  assert.equal(
    await toastCards.locator(".storage-mark title").textContent(),
    "冷冻",
  );
  const layout = await browser.newPage();
  layout.setDefaultTimeout(3500);
  const inventory = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("inventory.json")),
  );
  inventory.items = inventory.items.filter((b) => b.name === "牛奶");
  for (const b of inventory.items) b.location = "冷藏";
  await layout.addInitScript(
    (data) => localStorage.setItem("inventory.json", JSON.stringify(data)),
    inventory,
  );
  await layout.goto(server.resolvedUrls.local[0]);
  const milkCard = layout.locator("article").filter({ hasText: "牛奶" });
  for (const [width, height] of [
    [760, 560],
    [1920, 1080],
    [1152, 740],
  ]) {
    await layout.setViewportSize({ width, height });
    for (const label of ["全部食材", "全部调味料"]) {
      const tabs = layout.locator("nav button");
      assert.equal(await tabs.first().textContent(), label);
      assert.ok(
        await tabs.evaluateAll((buttons) =>
          buttons.every((b, i) => {
            const range = document.createRange();
            range.selectNodeContents(b.lastChild);
            const rect = b.getBoundingClientRect();
            return (
              range.getClientRects().length === 1 &&
              range.getBoundingClientRect().right <= rect.right + 1 &&
              rect.right <= window.innerWidth &&
              (!i || rect.left >= buttons[i - 1].getBoundingClientRect().right)
            );
          }),
        ),
      );
      await layout.locator("nav").getByText("调味料", { exact: true }).click();
    }
    const thermometer = await milkCard.locator(".storage-mark").boundingBox();
    const opened = await milkCard.locator(".open").boundingBox();
    assert.equal(thermometer.y, opened.y);
    assert.equal(opened.x - thermometer.x - thermometer.width, 5);
    const top = milkCard.locator(".gauge:not(.reserve) .bars button").first();
    const bottom = milkCard.locator(".reserve .sealed-bar");
    const a = await top.boundingBox();
    const b = await bottom.boundingBox();
    const bar = await bottom.evaluate((button) => {
      const style = getComputedStyle(button, "::after");
      return {
        shift: new DOMMatrix(style.transform).m42,
        height: parseFloat(style.height),
      };
    });
    assert.ok(
      bar.shift < 0 && (b.height - bar.height) / 2 + bar.shift > 0,
      `未开封长条应上移并留在自己的点击区域内（${width} × ${height}）`,
    );
    assert.ok(
      a.y + a.height <= b.y,
      `牛奶上下余量条在 ${width} × ${height} 重叠`,
    );
    await top.click({ trial: true });
    await bottom.click({ trial: true });
  }
  await milkCard.screenshot({ path: ".tools/milk.png" });
  await layout.locator("nav").getByText("冷藏").click();
  assert.equal(await milkCard.locator(".storage-mark").count(), 0);
  assert.equal(await milkCard.locator(".open").count(), 1);
  await layout.locator("nav").getByText("冷冻").click();
  await layout.getByLabel("添加食品").click();
  await layout.getByPlaceholder("食品名称").fill("牛奶");
  await layout
    .locator("aside")
    .getByRole("button", { name: "冷冻", pressed: true })
    .waitFor();
  await layout.keyboard.press("Escape");
  await layout.close();

  {
    // Simulate desktop IPC while a milk card and its detail panel are open.
    const gallery = await browser.newPage();
    gallery.setDefaultTimeout(4500);
    await gallery.addInitScript((inventory) => {
      window.isTauri = true;
      const milk = JSON.stringify({ 牛奶: { file: "milk.webp" } });
      window.files = {
        "index.json": ["1", milk],
        "milk.webp": ["1", "/illustrations/milk.webp"],
      };
      window.__TAURI_INTERNALS__ = {
        invoke: async (cmd, args) => {
          if (cmd === "read") return JSON.stringify(inventory);
          if (cmd === "gallery") {
            const result = {};
            for (const [file, stamp] of Object.entries(args.known)) {
              const next = window.files[file] ?? ["", null];
              if (stamp !== next[0]) result[file] = next;
            }
            return result;
          }
          return true;
        },
      };
    }, inventory);
    await gallery.goto(server.resolvedUrls.local[0]);
    await gallery.locator("article .art img").waitFor();
    await gallery.locator("article .face").click();
    const verifyImage = async (file) =>
      gallery.waitForFunction((file) => {
        const images = [...document.querySelectorAll(".art img")];
        return (
          images.length === 2 &&
          images.every((i) => i.src.endsWith(file) && i.naturalWidth > 0)
        );
      }, file);
    await verifyImage("milk.webp");
    await gallery.evaluate(
      () => (window.files["milk.webp"] = ["2", "/illustrations/apple.webp"]),
    );
    await verifyImage("apple.webp");
    await gallery.evaluate(() => delete window.files["milk.webp"]);
    await gallery.waitForFunction(
      () => document.querySelectorAll(".art svg").length === 2,
    );
    await gallery.evaluate(() => {
      window.files["index.json"] = [
        "2",
        JSON.stringify({ 鲜奶: { file: "fresh.webp", aliases: ["牛奶"] } }),
      ];
      window.files["fresh.webp"] = ["1", "/illustrations/milk.webp"];
    });
    await verifyImage("milk.webp");
    await gallery.evaluate(
      () =>
        (window.files["index.json"] = [
          "3",
          JSON.stringify({ 奶: { file: "fresh.webp" } }),
        ]),
    );
    await gallery.waitForFunction(
      () => document.querySelectorAll(".art svg").length === 2,
    );
    await gallery.close();
  }
  await page.screenshot({ path: ".tools/preview.png" });
  await page.getByLabel("设置").click();
  assert.equal(await page.getByText("滚动调节").count(), 0);
  await page.keyboard.press("Escape");
  const allTab = page.locator("nav button").first();
  assert.equal(await allTab.textContent(), "全部食材");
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
  await click("全部调味料");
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
  assert.equal(await allTab.textContent(), "全部食材");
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
  await soy.locator(".sealed-bar").waitFor();
  await page.mouse.move(500, 50);
  await page.waitForTimeout(200);
  await page.screenshot({ path: ".tools/filtered.png" });
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    const b = s.items.find((b) => b.name === "生抽" && b.pack === "未开封");
    b.expires = b.produced;
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await page.locator("article.expired").filter({ hasText: "生抽" }).waitFor();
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
  assert.equal(await input.inputValue(), "10");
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
  const panel = page.locator("aside");
  assert.equal(await panel.getByText("短保", { exact: true }).count(), 0);
  const unit = panel.getByLabel("保质期单位");
  assert.equal(await unit.inputValue(), "小时");
  const expiry = panel.getByLabel("expires");
  const original = await expiry.inputValue();
  await unit.selectOption("天");
  assert.equal(await expiry.inputValue(), original);
  await unit.selectOption("小时");
  await page.keyboard.press("Escape");
  await page.getByLabel("添加食品").click();
  await panel.getByPlaceholder("食品名称").fill("鲜奶测试");
  await panel.getByText("普通", { exact: true }).click();
  const start = panel.getByLabel("produced");
  assert.equal(await start.getAttribute("type"), "date");
  await unit.selectOption("小时");
  assert.equal(await start.getAttribute("type"), "datetime-local");
  await start.fill("2026-12-30T10:15");
  await panel.getByPlaceholder("选填").first().fill("48");
  await panel.getByText(/2027.01.01 10:15/).waitFor();
  await unit.selectOption("天");
  await panel.getByText(/2027.02.16 10:15/).waitFor();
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
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (s) => {
          window.copied = s;
        },
      },
    });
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
  await settings.getByText("复制接入提示词").click();
  const prompt = await settings.evaluate(() => window.copied);
  for (const part of [
    "C:/MyLarder",
    "AGENT_GUIDE.md",
    "inventory.json",
    "只读",
  ])
    assert.ok(prompt.includes(part));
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
  await settings.getByText("复制路径").click();
  assert.equal(
    await settings.evaluate(() => window.copied),
    "D:/厨房/MyLarder",
  );
  await settings.getByText("复制接入提示词").click();
  const updated = prompt.replace("C:/MyLarder", "D:/厨房/MyLarder");
  assert.equal(await settings.evaluate(() => window.copied), updated);
  await settings.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw Error("denied");
    };
  });
  await settings.getByText("复制路径").click();
  await settings.getByText("复制接入提示词").click();
  assert.equal(await settings.getByLabel("接入提示词").inputValue(), updated);
  const p = await browser.newPage({ viewport: { width: 1152, height: 740 } });
  p.setDefaultTimeout(3500);
  p.on("pageerror", console.error);
  await p.addInitScript(() =>
    localStorage.setItem("inventory.json", '{"schema_version":1,"items":[]}'),
  );
  await p.goto(server.resolvedUrls.local[0]);
  const btn = (name) =>
    p.getByRole("button", { name, exact: true }).first().click();
  const add = async (name, mode) => {
    await btn("添加食品");
    await p.getByPlaceholder("食品名称").fill(name);
    await btn(mode);
  };
  await add("洋葱", "散装数目");
  const detail = p.locator("aside");
  const assertLoose = async () => {
    assert.equal(
      await detail
        .getByText(/无包装|已开封|未开封|开封时间|开封后期限/)
        .count(),
      0,
    );
  };
  await assertLoose();
  await btn("余量");
  await btn("已开封");
  await btn("散装数目");
  await assertLoose();
  await p.waitForTimeout(300);
  await p.screenshot({ path: ".tools/loose.png" });
  assert.equal(await detail.getByText("总数").count(), 0);
  await p.getByLabel("散装数目剩余").fill("2");
  await p.getByLabel("检查间隔").fill("3");
  await btn("添加");
  const loose = p.locator("article .loose");
  const squares = loose.locator(".dot");
  assert.equal(await squares.count(), 2);
  const a = await squares.first().boundingBox(),
    b = await squares.last().boundingBox();
  assert.deepEqual([a.width, a.height, b.x - a.x], [11, 11, 16]);
  assert.equal(
    await squares.first().evaluate((el) => getComputedStyle(el).borderRadius),
    "3px",
  );
  await loose.hover();
  await btn("减少");
  assert.equal(await squares.count(), 1);
  await btn("减少");
  assert.equal(await squares.count(), 0);
  await btn("撤销");
  assert.equal(await squares.count(), 1);
  await loose.hover();
  await btn("增加");
  const looseInput = loose.getByLabel("剩余数量");
  assert.equal(await looseInput.inputValue(), "2");
  for (const n of [1, 3, 5, 10, 11, 15, 20]) {
    await looseInput.fill(String(n));
    await looseInput.press("Enter");
    assert.equal(await squares.count(), n > 10 ? 9 : n);
    assert.equal(await loose.locator(".trail i").count(), n > 10 ? 2 : 0);
    const positions = await squares.evaluateAll((els) =>
      els.map((e) => e.getBoundingClientRect().x),
    );
    assert.ok(positions.slice(1).every((v, i) => v - positions[i] === 16));
  }
  await loose.getByLabel("增加").click();
  assert.equal(await looseInput.inputValue(), "21");
  const assertLocked = async (mode) => {
    await detail.getByText(mode, { exact: true }).first().waitFor();
    for (const name of ["散装数目", "独立包装", "余量"])
      assert.equal(
        await detail.getByRole("button", { name, exact: true }).count(),
        0,
      );
  };
  await p.locator("article .face").click();
  await assertLocked("散装数目");
  assert.equal(await detail.getByText("总数").count(), 0);
  await assertLoose();
  await p.keyboard.press("Escape");
  await add("牛奶", "余量");
  await btn("已开封");
  await btn("添加");
  const dairy = p.locator("article").filter({ hasText: "牛奶" });
  await dairy.locator(".face").click();
  await assertLocked("余量");
  await p.keyboard.press("Escape");
  await add("牛奶", "独立包装");
  await btn("添加");
  await detail.getByText(/已有其他库存模式/).waitFor();
  await p.keyboard.press("Escape");
  assert.equal(await dairy.count(), 1);
  await dairy.locator(".face").click();
  await btn("删除本批次");
  await btn("取消");
  await btn("删除本批次");
  await btn("确认删除");
  assert.equal(await dairy.count(), 0);
  await add("牛奶", "独立包装");
  await p.getByLabel("独立包装剩余").fill("3");
  await btn("开封一份");
  await btn("添加");
  assert.equal(await dairy.locator(".dot").count(), 3);
  assert.equal(await dairy.locator(".ring").count(), 1);
  await dairy.locator(".face").click();
  await assertLocked("独立包装");
  await btn("删除本批次");
  await btn("确认删除");
  await add("金枪鱼罐头", "独立包装");
  await p.getByLabel("独立包装剩余").fill("24");
  await p.getByPlaceholder("选填").first().fill("48");
  await btn("开封一份");
  await btn("开封一份");
  await p.getByText("未开封 22").waitFor();
  await p.getByText("已开封 2").waitFor();
  await p.screenshot({ path: ".tools/pack-panel.png" });
  await btn("添加");
  const pack = p.locator("article").filter({ hasText: "金枪鱼罐头" });
  const check = async (n, k) => {
    assert.equal(await pack.locator(".dot").count(), n > 10 ? 9 : n);
    assert.equal(await pack.locator(".ring").count(), k);
    assert.equal(await pack.locator(".trail i").count(), n > 10 ? 2 : 0);
    assert.equal(await pack.getByLabel("剩余数量").inputValue(), String(n));
  };
  await check(24, 2);
  await p.mouse.move(500, 50);
  await p.waitForTimeout(350);
  await p.screenshot({ path: ".tools/pack.png" });
  const minus = async (n) => {
    await pack.locator(".gauge").hover();
    assert.equal(await pack.locator("input").inputValue(), String(n));
    await pack.getByLabel("减少").click();
  };
  await minus(24);
  await check(23, 1);
  assert.equal(await squares.count(), 9);
  await btn("撤销");
  await check(24, 2);
  await btn("未开封");
  await check(22, 0);
  await minus(22);
  await btn("未开封");
  await check(23, 2);
  await pack.locator(".gauge").hover();
  const editCount = pack.getByLabel("剩余数量");
  await editCount.fill("12");
  await editCount.press("Enter");
  await check(12, 0);
  await btn("撤销");
  await check(23, 2);
  const q = await browser.newPage({ viewport: { width: 1152, height: 740 } });
  q.setDefaultTimeout(4000);
  await q.addInitScript(() => {
    const b = {
      name: "苹果",
      id: "fruit",
      mode: "余量",
      location: "常温",
      pack: "无包装",
      total: 3,
      remaining: 3,
      type: "无明确日期",
      recorded_at: "2024-01-01T10:00",
      check_interval: 3,
      check_unit: "天",
    };
    localStorage.setItem(
      "inventory.json",
      JSON.stringify({
        schema_version: 1,
        items: [
          b,
          { ...b, id: "veg", name: "番茄", check_interval: undefined },
          { ...b, id: "sealed", name: "番茄", pack: "未开封" },
        ],
      }),
    );
  });
  await q.goto(server.resolvedUrls.local[0]);
  const fruit = q.locator("article").filter({ hasText: "苹果" });
  await q.locator("article.inspect").waitFor();
  await q.locator(".reserve.inspect").waitFor();
  const reminder = q.locator(".notice.inspect");
  await reminder.getByText("苹果").click();
  await q.getByText("标记本批已用完").click();
  await fruit.waitFor({ state: "detached" });
  await q.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem("inventory.json")).items[0].remaining ===
      0,
  );
  await reminder.getByText("番茄").waitFor();
  await q.getByText("撤销").click();
  await reminder.getByText("苹果").waitFor();
  assert.equal(await fruit.getAttribute("class"), "inspect");
  await fruit.locator(".bars button").first().dblclick();
  await fruit.waitFor({ state: "detached" });
  await q.getByText("撤销").click();
  assert.equal(await fruit.locator(".full").count(), 3);
  await reminder.getByText("苹果").click();
  await q.getByLabel("检查周期单位").selectOption("小时");
  await q.getByLabel("检查间隔").fill("6");
  await q.waitForTimeout(300);
  await q.screenshot({ path: ".tools/inspection.png" });
  await q.getByText("已检查", { exact: true }).click();
  assert.equal(await fruit.getAttribute("class"), "");
  await reminder.getByText("番茄").waitFor();
  await q.getByLabel("关闭检查提醒").click();
  await q.locator(".reserve.inspect").waitFor();
  await fruit.locator(".face").click();
  await q.getByText(/下次检查/).waitFor();
  await q.getByText("已检查", { exact: true }).click();
  await q.waitForTimeout(600);
  const external = async (change) => q.evaluate(change);
  await external(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    s.items[0].checked_at = "2024-01-02T10:00";
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await reminder.getByText("苹果").waitFor();
  await fruit.locator(".bars button").nth(1).click();
  await reminder.waitFor({ state: "hidden" });
  assert.equal(await fruit.getAttribute("class"), "");
  await q.waitForTimeout(600);
  await external(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    s.items[0].remaining = 1;
    s.items[0].checked_at = "2024-01-02T10:00";
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await reminder.getByText("苹果").waitFor();
  await external(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    s.items[0].remaining = 2;
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await reminder.waitFor({ state: "hidden" });
  await q.waitForFunction(
    () =>
      JSON.parse(localStorage.getItem("inventory.json")).items[0].checked_at !==
      "2024-01-02T10:00",
  );
  await q.evaluate(() => {
    const s = JSON.parse(localStorage.getItem("inventory.json"));
    Object.assign(s.items[0], {
      mode: "数量",
      id: "counted",
      total: 6,
      remaining: 1,
    });
    localStorage.setItem("inventory.json", JSON.stringify(s));
  });
  await fruit.locator(".numeric").hover();
  await fruit.getByLabel("减少").click();
  await fruit.waitFor({ state: "detached" });
  await q.getByText("撤销").click();
  await fruit.locator(".face").click();
  await q.getByText("标记本批已用完").click();
  await fruit.waitFor({ state: "detached" });
  const old = await browser.newPage();
  old.setDefaultTimeout(4000);
  await old.addInitScript(() =>
    localStorage.setItem(
      "inventory.json",
      JSON.stringify({
        schema_version: 1,
        items: [
          {
            name: "鸡蛋",
            mode: "数量",
            total: 30,
            remaining: 21,
            location: "冷藏",
            id: "old",
            recorded_at: "2026-01-01",
            type: "无明确日期",
            pack: "无包装",
          },
        ],
      }),
    ),
  );
  await old.goto(server.resolvedUrls.local[0]);
  await old.locator(".trail").waitFor();
  await old.locator(".loose").hover();
  await old.getByLabel("增加").click();
  assert.equal(await old.getByLabel("剩余数量").inputValue(), "22");
  await old.getByText("撤销").click();
  assert.equal(await old.getByLabel("剩余数量").inputValue(), "21");
  const gallery = await browser.newPage({
    viewport: { width: 1152, height: 740 },
  });
  gallery.setDefaultTimeout(4000);
  await gallery.addInitScript(() => {
    const base = {
      type: "无明确日期",
      location: "冷藏",
      recorded_at: "2025-01-01T00:00",
      pack: "无包装",
      mode: "数量",
    };
    const rows = [
      ["苹果", 8],
      ["牛奶", 8, 2],
      ["番茄", 10],
      ["吐司", 10, 2],
      ["鸡蛋", 30],
      ["黄油", 24, 3],
      ["土豆", 11],
      ["牛肉", 12, 2],
      ["洋葱", 2],
      ["柠檬", 12],
    ];
    const items = rows.map(([name, remaining, k], i) => ({
      ...base,
      id: String(i),
      name,
      remaining,
      ...(k
        ? {
            mode: "独立包装",
            pack: "独立包装",
            openings: Array(k).fill("2026-01-01T10:00"),
          }
        : {}),
    }));
    items.push({
      ...base,
      id: "hidden",
      name: "土豆",
      remaining: 2,
      type: "普通",
      expires: "2025-01-10",
    });
    localStorage.setItem(
      "inventory.json",
      JSON.stringify({ schema_version: 1, items }),
    );
  });
  await gallery.goto(server.resolvedUrls.local[0]);
  const steak = gallery.locator("article").filter({ hasText: "牛肉" });
  const potato = gallery.locator("article").filter({ hasText: "土豆" });
  await gallery.locator(".notice").click();
  await potato.locator(".trail.expired").waitFor();
  assert.equal(await potato.locator(".dot.expired").count(), 0);
  assert.equal(await steak.locator(".ring").count(), 2);
  assert.equal(await steak.locator(".trail").count(), 1);
  await gallery.waitForTimeout(350);
  await gallery.screenshot({ path: ".tools/single-line.png" });
  await gallery.locator("nav").getByText("未开封").click();
  assert.equal(await steak.locator(".trail").count(), 0);
  assert.equal(await steak.locator(".dot").count(), 10);
  await gallery.locator("nav").getByText("未开封").click();
  for (const [width, height] of [
    [760, 560],
    [1152, 740],
    [1920, 1080],
  ]) {
    await gallery.setViewportSize({ width, height });
    assert.ok(
      await gallery.locator(".dot-row").evaluateAll((rows) =>
        rows.every((row) => {
          const a = row.closest("article").getBoundingClientRect(),
            r = row.getBoundingClientRect();
          return r.left >= a.left && r.right <= a.right && r.height <= 12;
        }),
      ),
    );
  }
  console.log("UI checks passed");
} finally {
  await browser.close();
  server.httpServer.close();
}

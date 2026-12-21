import assert from "node:assert/strict";
import { expect, chromium } from "@playwright/test";

const base = process.env.PRIEM_TEST_URL ?? "http://127.0.0.1:8000";
const browser = await chromium.launch({ channel: process.env.PRIEM_TEST_CHROME ?? "chrome" });
const id = "transcript-hover-test";
const patient = { id: "p1", name: "Тестовый пациент", birth_date: "", note: "", demo: 0, encounters_count: 1 };
const original = { id, patient_id: patient.id, patient, title: "Тестовый приём",
  date: "2026-12-04", status: "draft", scenario_id: null, input_version: 1,
  transcript: [
    { speaker: "Врач", text: "Первая длинная реплика для проверки позиционирования курсора.", time: "00:00" },
    { speaker: "Пациент", text: "Вторая реплика остаётся на месте.", time: "00:03" },
    { speaker: "Врач", text: "Ещё одна реплика врача.", time: "00:06" },
  ], card: Object.fromEntries(["complaints","duration","history","allergies","medications","research"].map(key => [key, { value: "", status: "missing", source: null }])), notes: "", analysis: null, analysis_stale: false, attachments: [], documents: [] };

async function setup(options, full = false, onPut = null) {
  const page = await browser.newPage(options);
  page.on("pageerror", error => console.error(error));
  page.on("console", msg => { if (msg.type() === "error") console.error(msg.text()); });
  page.setDefaultTimeout(6000);
  let saved = null, server = original;
  const writes = [];
  await page.route(url => url.pathname.startsWith("/api/"), route =>
    route.fulfill({ json: [] }));
  await page.route("**/workspace/api/**", async route => {
    const path = new URL(route.request().url()).pathname.split("/workspace/api")[1];
    let data = [];
    if (path === "/auth/me") data = { id: "test", name: "Проверка", username: "test", email: "fixture@example.test" };
    if (["/preferences", "/profile"].includes(path)) data = {};
    if (path === "/asr/profiles") data = [{ id: "standard", title: "Без словаря" }];
    if (path === "/asr/preference") data = { profile_id: "standard" };
    if (path === "/encounters/" + id) data = server;
    if (path === "/encounters/" + id + "/transcript" && route.request().method() === "PUT") {
      const body = route.request().postDataJSON();
      writes.push(body);
      if (onPut) {
        const outcome = await onPut({body, run: writes.length, server});
        if (outcome?.server) server = outcome.server;
        if (outcome?.status) return route.fulfill({ status: outcome.status, json: {detail: "Test failure"} });
      }
      if (body.expected_version !== server.input_version)
        return route.fulfill({status: 409, json: {detail: "Version mismatch"}});
      saved = body;
      data = server = { ...server, input_version: server.input_version + 1, transcript: body.segments };
    }
    await route.fulfill({ json: data });
  });
  await page.goto(base + "/app#visit/" + id + (full ? "/text" : ""));
  await expect(page.locator("p.visit-edit-surface").first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  return { page, getSaved: () => saved, writes };
}

try {
  for (const [theme, full] of [["dark", false], ["light", true]]) {
    const { page, getSaved } = await setup({ colorScheme: theme, viewport: { width: 1250, height: 900 } }, full);
    const toolbarMenu = page.locator(".visit-action-menu");
    const toolbarDots = toolbarMenu.locator("summary");
    const search = page.locator(".visit-document-trigger");
    const phrase = page.locator("p.visit-edit-surface").first();
    const phraseDots = page.locator(".phrase-edit-trigger");
    const title = page.locator(".visit-title-field");
    const editorPanel = page.locator(".phrase-editor");
    await page.mouse.move(4,4);
    await expect(toolbarDots).toBeVisible();
    await expect(phraseDots).toHaveCount(0);
    const slowPass = async locator => {
      const area = await locator.boundingBox();
      assert.ok(area);
      const y = area.y + area.height / 2;
      await page.mouse.move(area.x - 3, y);
      for (let k = 1; k <= 6; k++) {
        await page.mouse.move(area.x + area.width * k / 7, y);
        await page.waitForTimeout(45);
      }
    };
    const menuBox = await toolbarDots.boundingBox();
    await toolbarDots.hover();
    await expect(toolbarDots.locator("circle").first()).toHaveCSS("animation-name", "visit-tool-dots-wave");
    await expect(toolbarDots.locator("circle").nth(2)).toHaveCSS("animation-delay", "0.064s");
    assert.deepEqual(await toolbarDots.boundingBox(), menuBox);
    if (!full) {
      const searchBox = await search.boundingBox();
      await slowPass(search);
      await expect.poll(() => search.locator("svg").evaluate(el => getComputedStyle(el).transform)).not.toBe("none");
      assert.deepEqual(await search.boundingBox(), searchBox);
      const iconBox = await search.locator("svg").boundingBox();
      assert.ok(iconBox.x > searchBox.x && iconBox.y > searchBox.y &&
        iconBox.x + iconBox.width < searchBox.x + searchBox.width &&
        iconBox.y + iconBox.height < searchBox.y + searchBox.height);
      await expect(search).toHaveAttribute("aria-expanded", "false");
      await search.press("Enter");
      await expect(search).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(search).toHaveAttribute("aria-expanded", "false");
    }
    await page.mouse.move(4,4);
    for (const control of [title, toolbarDots, phrase]) await slowPass(control);
    await expect(title).not.toBeFocused();
    await expect(toolbarMenu).not.toHaveAttribute("open","");
    await expect(editorPanel).toHaveCount(0);
    await expect(page.locator("textarea.visit-inline-transcript")).toHaveCount(0);
    await toolbarDots.click();
    await expect(toolbarMenu).toHaveAttribute("open","");
    await slowPass(toolbarMenu.locator(".visit-action-options > button").last());
    await page.mouse.move(4,4);
    await expect(toolbarMenu).toHaveAttribute("open","");
    await expect(page.locator("dialog[open]")).toHaveCount(0);
    await expect(toolbarDots).toBeVisible();
    await toolbarDots.press("Escape");
    await expect(toolbarMenu).not.toHaveAttribute("open","");
    await phrase.click({button: "right"});
    await expect(editorPanel).toBeVisible();
    await page.mouse.move(4,4);
    await expect(phraseDots).toHaveCount(0);
    await editorPanel.getByRole("button", {name:/^Отмена$|^Cancel$/i}).click();
    await expect(editorPanel).toHaveCount(0);
    await expect(phrase).toBeFocused();
    await phrase.press("Shift+F10");
    await expect(editorPanel).toBeVisible();
    await editorPanel.getByRole("button", {name:/^Отмена$|^Cancel$/i}).click();
    await expect(editorPanel).toHaveCount(0);
    const first = page.locator("p.visit-edit-surface").first();
    const second = page.locator(".transcript-segment").nth(1);
    const position = await second.boundingBox();
    const editor = page.locator("textarea.visit-inline-transcript");
    await page.mouse.move(4,4);
    const plain = "rgba(0, 0, 0, 0)";
    await expect(first).toHaveCSS("background-color", plain);
    const firstBox = await first.boundingBox();
    const expandedWash = /-4px 0px 0px 5px.*4px 0px 0px 5px/;
    await first.hover({position: {x: 40, y: 10}});
    await expect(first).toHaveCSS("cursor","pointer");
    await expect.poll(() => first.evaluate(el => getComputedStyle(el).backgroundColor)).not.toBe(plain);
    await expect(editor).toHaveCount(0);
    await expect(first).toHaveCSS("box-shadow", expandedWash);
    assert.deepEqual(await first.boundingBox(), firstBox);
    assert.deepEqual(await second.boundingBox(), position);
    assert.ok(await first.evaluate(el => {
      const r = el.getBoundingClientRect();
      return document.elementFromPoint(r.left - 3, r.top + r.height / 2) !== el;
    }), "painted margin must not become a hit target");
    await page.mouse.move(4,4);
    await expect.poll(() => first.evaluate(el => getComputedStyle(el).backgroundColor)).toBe(plain);
    await first.click({position: {x: 45, y: 10}});
    await expect(editor).toBeFocused();
    await expect(editor).toHaveCSS("box-shadow", expandedWash);
    const caret = await editor.evaluate(el => el.selectionStart);
    assert.ok(caret > 0 && caret < original.transcript[0].text.length, String(caret));
    const after = await second.boundingBox();
    assert.ok(Math.abs(after.y - position.y) <= 1, JSON.stringify({after,position}));
    await page.mouse.move(4,4);
    await expect(editor).toBeFocused();
    await editor.fill("Исправленный тестовый текст.");
    await expect(page.getByRole("button", {name: /Сохранить текст|Save (text|transcript)/i})).toHaveCount(0);
    await expect.poll(() => getSaved()?.segments[0].text).toBe("Исправленный тестовый текст.");
    await editor.blur();
    await expect(first).toHaveText("Исправленный тестовый текст.");
    await expect(first).toHaveAttribute("data-editable", "true");
    await first.focus();
    await expect(first).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(editor).toBeFocused();
    await editor.blur();
    const names = page.locator(".visit-speaker-label");
    const name = names.first();
    await name.hover();
    await expect(page.locator(".visit-speaker-name input")).toHaveCount(0);
    const timePosition = await page.locator(".segment-meta > span:nth-child(2)").first().boundingBox();
    await name.click({position: {x: 15, y: 8}});
    const nameEditor = page.locator(".visit-speaker-name input");
    await expect(nameEditor).toBeFocused();
    assert.deepEqual(await nameEditor.evaluate(el => [el.selectionStart, el.selectionEnd]).then(([a,b]) => [a === b,a > 0]), [true,true]);
    await expect(nameEditor).toHaveCSS("outline-style", "none");
    await expect(nameEditor).toHaveCSS("box-shadow", "none");
    const timeEditPosition = await page.locator(".segment-meta > span:nth-child(2)").first().boundingBox();
    assert.ok(Math.abs(timePosition.x - timeEditPosition.x) <= 3);
    await nameEditor.fill("Отменённое имя");
    await nameEditor.press("Escape");
    await expect(names.first()).toHaveText("Врач");
    await expect(names.first()).toBeFocused();
    await names.first().press("Enter");
    await expect(nameEditor).toBeFocused();
    await nameEditor.fill("    ");
    await nameEditor.press("Enter");
    await expect(names.first()).toHaveText("Врач");
    await names.first().click();
    await nameEditor.fill("  Дежурный врач  ");
    if (full) await page.mouse.click(4,4);
    else await nameEditor.press("Enter");
    await expect(names).toHaveText(["Дежурный врач", "Пациент", "Дежурный врач"]);
    await expect.poll(() => getSaved()?.segments.map(s => s.speaker)).toEqual(["Дежурный врач", "Пациент", "Дежурный врач"]);
    assert.equal(getSaved().segments[0].text, "Исправленный тестовый текст.");
    await page.close();
  }
  const { page } = await setup({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  const first = page.locator("p.visit-edit-surface").first();
  await expect(first).toHaveCSS("transition-duration","0s");
  const reducedMenuButton = page.locator(".visit-action-menu > summary");
  await reducedMenuButton.tap();
  await expect(page.locator(".visit-action-menu")).toHaveAttribute("open", "");
  await expect(reducedMenuButton.locator("circle").first()).toHaveCSS("animation-name", "none");
  await expect(page.locator(".visit-document-trigger > svg")).toHaveCSS("transition-duration", "0s");
  await reducedMenuButton.tap();

  await expect(page.locator("textarea.visit-inline-transcript")).toHaveCount(0);
  await first.tap();
  await expect(page.locator("textarea.visit-inline-transcript")).toBeFocused();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  const narrowName = page.locator(".visit-speaker-label").first();
  await narrowName.tap();
  const narrowEditor = page.locator(".visit-speaker-name input");
  await expect(narrowEditor).toBeFocused();
  await narrowEditor.fill("Очень длинное имя говорящего в узком окне для проверки");
  await narrowEditor.press("Enter");
  await expect(narrowName).toHaveText("Очень длинное имя говорящего в узком окне для проверки");
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.close();
  for (const [width, touch] of [[1200, false], [320, true]]) {
    const { page: p, getSaved } = await setup({
      viewport: { width, height: 900 }, hasTouch: touch, isMobile: touch,
      colorScheme: touch ? "light" : "dark",
    });
    const utterance = p.locator("p.visit-edit-surface").first();
    await utterance.dispatchEvent("contextmenu", {button: 2});
    const editor = p.locator(".phrase-editor");
    await expect(editor).toBeVisible();
    const text = editor.locator("textarea").first();
    await expect(text).toBeFocused();
    await text.fill("Короткая фраза.");
    const box = await editor.boundingBox();
    assert.ok(box.height <= (touch ? 102 : 90), JSON.stringify(box));
    const toolStrip = editor.locator(".phrase-editor-actions");
    await expect(toolStrip.locator("button")).toHaveCount(4);
    for (const button of await toolStrip.locator("button").all()) {
      const area = await button.boundingBox();
      assert.ok(area.width <= (touch ? 38 : 28));
      assert.equal((await button.textContent()).trim(), "");
      assert.ok(await button.getAttribute("aria-label"));
      assert.ok(await button.getAttribute("title"));
    }
    await expect(editor.locator("input, datalist")).toHaveCount(0);
    if (process.env.PRIEM_TEST_SHOTS === "1") {
      await editor.screenshot({path: `/tmp/priem-compact-phrase-${width}.png`});
    }
    await text.fill("Первая фраза. Вторая фраза.");
    await text.evaluate(el => el.setSelectionRange(12, 12));
    await text.press("ArrowRight");
    assert.equal(await text.evaluate(el => el.selectionStart), 13);
    const split = editor.getByRole("button", {name: /^(Разделить|Split)$/});
    await expect(split).toBeEnabled();
    await split.click();
    await expect(editor.locator("textarea")).toHaveCount(2);
    await editor.getByRole("button", {name: /^(Объединить с предыдущей|Merge with previous)$/}).click();
    await expect(editor.locator("textarea")).toHaveCount(1);
    await text.fill("Длинная проверочная реплика. ".repeat(30));
    await expect.poll(async () => (await text.boundingBox()).height).toBeGreaterThan(45);
    await text.fill("Сохранённая фраза.");
    await editor.getByRole("button", {name: /^(Сохранить|Save)$/}).click();
    await expect(utterance).toHaveText("Сохранённая фраза.");
    assert.equal(getSaved().segments[0].text, "Сохранённая фраза.");
    assert.equal(getSaved().segments[0].speaker, "Врач");
    await p.close();
  }
  // An edit made while the first write is waiting must reach the server with the next version.
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const slow = await setup({ viewport: { width: 1100, height: 850 } }, false,
    ({run}) => run === 1 ? gate : null);
  const edit = slow.page.locator("textarea.visit-inline-transcript");
  await slow.page.locator("p.visit-edit-surface").first().click();
  await edit.fill("Первая правка");
  await expect.poll(() => slow.writes.length).toBe(1);
  await edit.fill("Вторая правка пока сервер отвечает");
  release();
  await expect.poll(() => slow.getSaved()?.segments[0].text).toBe("Вторая правка пока сервер отвечает");
  assert.deepEqual(slow.writes.map(w => w.expected_version), [1, 2]);
  await slow.page.reload();
  await expect(slow.page.locator("p.visit-edit-surface").first()).toHaveText("Вторая правка пока сервер отвечает");
  await slow.page.close();

  const transient = await setup({ viewport: { width: 1100, height: 850 } }, false,
    ({run}) => run === 1 ? { status: 503 } : null);
  await transient.page.locator("p.visit-edit-surface").first().click();
  await transient.page.locator("textarea.visit-inline-transcript").fill("Сохраняется после сбоя сервера");
  await expect.poll(() => transient.getSaved()?.segments[0].text).toBe("Сохраняется после сбоя сервера");
  assert.deepEqual(transient.writes.map(w => w.expected_version), [1, 1]);
  await transient.page.close();

  const conflict = await setup({ viewport: { width: 1100, height: 850 } }, false,
    ({run, server}) => run === 1 ? {
      status: 409, server: { ...server, input_version: 2,
        transcript: [{...server.transcript[0], text: "Правка из другого окна"}, ...server.transcript.slice(1)] },
    } : null);
  await conflict.page.locator("p.visit-edit-surface").first().click();
  await conflict.page.locator("textarea.visit-inline-transcript").fill("Локальная правка остаётся в черновике");
  await expect(conflict.page.locator(".transcript-save-error")).toContainText(/другом окне|another window/i);
  await expect(conflict.page.locator("textarea.visit-inline-transcript")).toHaveValue("Локальная правка остаётся в черновике");
  assert.equal(conflict.writes.length, 1);
  assert.equal(conflict.getSaved(), null);
  await conflict.page.close();
  console.log("OK: slow pointer, no row ellipses, preserved toolbar menu, click, context actions, Escape, dark/light, keyboard, touch, autosave, retry and version conflict protection");
} finally {
  await browser.close();
}

/** Synthetic visit only. Exercise independent draft creation, editing and window management. */
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";

async function run(scenario) {
  const base = new URL(process.env.PRIEM_CHECK_URL);
  assert.equal(base.origin, "http://127.0.0.1:18947");
  assert.equal(process.env.PRIEM_CHECK_ISOLATED, "1");
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 900 } });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    async function api(path, data) {
      const response = await page.request.fetch(new URL("/workspace/api" + path, base).href, {
        method: data ? "POST" : "GET",
        data,
        headers: { "X-Requested-With": "priem" },
      });
      assert.ok(response.ok(), path + " " + response.status());
      return response.json();
    }
    await api("/auth/login", { username: "doctor", password: process.env.PRIEM_CHECK_PASSWORD });
    const patient = await api("/patients", { name: "Проверка окон " + Date.now(), birth_date: "2001-02-03" });
    const visit = await api("/encounters", { patient_id: patient.id });
    await page.goto(new URL("/app#visit/" + visit.id, base).href);
    const shots = process.env.PRIEM_AUDIT_DIR;
    const shot = async (name) => {
      if (shots) await page.screenshot({ path: shots + "/" + name + ".png" });
    };
    const search = page.locator(".visit-document-trigger");
    const input = page.locator(".visit-document-query input");
    const all = page.locator(".inline-visit-sheet");
    const donor = all.nth(0),
      card = all.nth(1);
    const active = page.locator(".inline-visit-sheet[data-active=true]");
    const tabs = page.locator(".visit-sheet-dock .visit-sheet-tabs button");
    const field = (sheet, id) => sheet.locator('[data-field-id="' + id + '"] :is(input,textarea)');
    const drafts = () => api("/encounters/" + visit.id + "/form-drafts");
    const openBoth = async () => {
      await search.click();
      for (const id of ["448-donations-2026", "072-2025"]) {
        await input.fill(id.slice(0, 3) + "/у");
        const row = page
          .locator(".visit-document-row")
          .filter({ has: page.locator('[data-form-id="' + id + '"]') });
        await row.getByRole("checkbox").click();
        await expect(row.getByRole("checkbox")).toBeChecked();
      }
      await shot("selection");
      await page.getByRole("button", { name: "Открыть · 2" }).click();
      await expect(all).toHaveCount(2);
      await expect(field(donor, "m_p0_002")).toHaveValue(patient.name);
      await expect(field(card, "auto_p0_548_654")).toHaveValue(patient.name);
      for (const sheet of [donor, card])
        await expect(sheet.locator("figure img").first()).toHaveAttribute("src", /^blob:/);
    };
    await scenario({
      page,
      api,
      visit,
      base,
      patient,
      search,
      input,
      all,
      active,
      donor,
      card,
      tabs,
      field,
      drafts,
      openBoth,
      shot,
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
}
await run(async function editing({
  page,
  patient,
  api,
  search,
  input,
  all,
  active,
  donor,
  card,
  tabs,
  field,
  drafts,
  openBoth,
  shot,
}) {
  await openBoth();
  await shot("two");
  const first = await donor.boundingBox(),
    second = await card.boundingBox();
  assert.ok(first.x + first.width < second.x);
  const count = field(donor, "m_p0_007");
  const note = field(card, "auto_p1_181_126");
  await count.fill("7");
  await expect(donor).toHaveAttribute("aria-busy", "true");
  await expect(card.locator(".inline-visit-sheet-close")).toBeEnabled();
  await note.fill("Данные проверки");
  await note.blur();
  for (const sheet of [donor, card]) await expect(sheet).toHaveAttribute("aria-busy", "false");
  const saved = await drafts();
  assert.equal(saved.length, 2);
  for (const item of saved) {
    const { values } = await api("/form-drafts/" + item.id);
    if (item.form_id === "072-2025") assert.equal(values.auto_p1_181_126, "Данные проверки");
    else assert.equal(values.m_p0_007, "7");
  }
  await page.getByTitle("Добавить бланк").click();
  await input.fill("448/у");
  await input.press("Enter");
  await expect(active).toHaveAttribute("data-sheet-id", "1");
  await expect(all).toHaveCount(2);
  await expect(count).toHaveValue("7");
  async function drag(target, dx, dy) {
    const box = await target.boundingBox();
    const x = box.x + box.width / 2,
      y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
  }
  for (const edge of ["n", "s", "e", "w", "ne", "sw", "se", "nw"]) {
    const handle = donor.locator('[data-edge="' + edge + '"]');
    await handle.hover();
    await expect(handle).toHaveCSS("cursor", /-resize/);
    const before = await donor.boundingBox();
    const dx = edge.includes("w") ? 10 : edge.includes("e") ? -10 : 0;
    const dy = edge.includes("n") ? 10 : edge.includes("s") ? -10 : 0;
    await drag(handle, dx, dy);
    const after = await donor.boundingBox();
    assert.deepEqual(
      after,
      {
        x: before.x + Math.max(0, dx),
        y: before.y + Math.max(0, dy),
        width: before.width - Math.abs(dx),
        height: before.height - Math.abs(dy),
      },
      edge,
    );
  }
  await drag(donor.locator(".inline-visit-sheet-move"), -700, -550);
  const moved = await donor.boundingBox();
  assert.equal(moved.x, 0);
  assert.equal(moved.y, 0);
  // The actual handle, not the sidebar underneath, must receive the next drag.
  await donor.locator(".inline-visit-sheet-move").click({ position: { x: 22, y: 16 }, trial: true });
  await shot("moved");
  await tabs.nth(1).click();
  await expect(card).toHaveAttribute("data-active", "true");
  await page.getByTitle("Упорядочить листы").click();
  await expect.poll(() => donor.boundingBox()).toEqual(first);
  await page.getByTitle("Проверить PDF").click();
  await expect(page.locator(".form-studio")).toBeVisible();
  const studio = page.locator(".form-studio");
  await expect(studio.locator(".studio-entry-tabs, .studio-entry, .studio-fields")).toHaveCount(0);
  await expect(field(studio, "auto_p0_548_654")).toHaveValue(patient.name);
  await shot("review-sheet");
  await studio.getByRole("button", { name: "Следующая страница" }).click();
  await expect(field(studio, "auto_p1_181_126")).toHaveValue("Данные проверки");
  await studio.getByRole("button", { name: "Проверить лист" }).click();
  await expect(studio.getByRole("button", { name: "Подтвердить бланк" })).toBeEnabled({ timeout: 15000 });
  await studio.getByRole("button", { name: /К бланку/ }).click();
  await expect(field(studio, "auto_p0_548_654")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".form-studio")).toHaveCount(0);
  await expect(note).toHaveValue("Данные проверки");
  await expect(count).toHaveValue("7");
  await search.click();
  await input.fill("088/у");
  await input.press("Enter");
  await expect(all).toHaveCount(3);
  await expect(active.locator("figure img").first()).toHaveAttribute("src", /^blob:/);
  await donor.locator(".inline-visit-sheet-move").click({ position: { x: 22, y: 16 }, trial: true });
  await shot("three");
  await active.locator(".inline-visit-sheet-close").click();
  await expect(all).toHaveCount(2);
  await expect(card).toBeFocused();
  await page.setViewportSize({ width: 390, height: 820 });
  await tabs.first().click();
  await expect(donor).toHaveAttribute("data-active", "true");
  await expect(donor).toBeFocused();
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getTiming().iterations === 1)
        .map((a) => a.finished.catch(() => {})),
    ),
  );
  await shot("mobile-pair");
  await page.keyboard.press("Escape");
  await expect(all).toHaveCount(1);
  await expect(field(active, "auto_p1_181_126")).toHaveValue("Данные проверки");
  await expect(active).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(all).toHaveCount(0);
  await page.reload();
  await openBoth();
  await expect(count).toHaveValue("7");
  await expect(note).toHaveValue("Данные проверки");
  await page.locator(".inline-visit-back").click();
  await expect(page.locator(".visit-restore-sheets")).toBeInViewport();
  await page.locator(".visit-restore-sheets").click();
  await expect(card).toBeVisible();
  await page.locator(".visit-action-menu summary").click();
  await page.getByRole("button", { name: "Проверить и скачать PDF" }).click();
  await expect(studio).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(studio).toHaveCount(0);
  assert.equal((await drafts()).length, 3);

  console.log(
    "PASS: multi-select, independent autofill, editing, review, drag, 8 edges, stacking, mobile, reopen",
  );
});
await run(async function navigation({
  page,
  api,
  visit,
  base,
  patient,
  search,
  input,
  all,
  active,
  donor,
  card,
  tabs,
  field,
  drafts,
  openBoth,
  shot,
}) {
  const other = await api("/encounters", { new_patient: true });
  const record = page.getByRole("tab", { name: "Приём", exact: true });
  const overview = page.getByRole("tab", { name: "Краткий обзор" });
  const documents = page.getByRole("tab", { name: /Документы/ });
  await expect(record).toBeVisible();
  await expect(record).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await shot("initial-visit");
  await openBoth();
  const note = field(card, "auto_p1_181_126");
  const count = field(donor, "m_p0_007");
  await count.fill("8");
  await overview.click();
  await expect(overview).toHaveClass(/active/);
  await expect(donor).toBeHidden();
  await expect(page.locator(".visit-sheet-dock")).toBeHidden();
  await expect(donor).toHaveAttribute("aria-busy", "false");
  await documents.click();
  await record.click();
  await expect(record).toHaveClass(/active/);
  await expect(count).toHaveValue("8");
  await expect(donor).toHaveAttribute("data-active", "true");
  await donor.locator(".inline-visit-sheet-move").press("Shift+ArrowDown");
  await donor.locator("[data-edge=se]").press("Shift+ArrowLeft");
  const position = await donor.boundingBox();
  const scroller = card.locator(".inline-visit-sheet-scroll");
  await note.fill("Запомнить правки");
  await note.blur();
  await expect(card).toHaveAttribute("aria-busy", "false");
  await card.locator(".inline-visit-sheet-zoom").click();
  await card.locator(".visit-sheet-zoom-step").last().click();
  await page.keyboard.press("Escape");
  await expect(card).toHaveAttribute("data-reading", "false");
  await scroller.evaluate((el) => {
    el.scrollTop = 255;
  });
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(255);
  await page.locator(".inline-visit-back").click();
  await expect(donor).toBeHidden();
  await expect(page.locator(".visit-restore-sheets")).toHaveText("2");
  await page.locator(".visit-restore-sheets").click();
  await expect(card).toBeVisible();
  await expect.poll(() => donor.boundingBox()).toEqual(position);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(255);
  await documents.click();
  await record.click();
  await expect.poll(() => donor.boundingBox()).toEqual(position);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(255);
  await page.reload();
  await expect(all).toHaveCount(2);
  await expect(note).toHaveValue("Запомнить правки");
  await expect(count).toHaveValue("8");
  await expect(card).toHaveAttribute("data-active", "true");
  await expect.poll(() => donor.boundingBox()).toEqual(position);
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBe(255);
  await card.locator(".inline-visit-sheet-zoom").click();
  await expect(card.locator(".visit-sheet-zoom-value")).toHaveText("110%");
  await page.keyboard.press("Escape");
  await page.locator(".sidebar").getByRole("button", { name: "Главная" }).click();
  const rows = page.locator(".visit-list li");
  await expect(rows.first()).toHaveCSS("border-top-width", "0px");
  await expect(rows.nth(1)).toHaveCSS("border-top-width", "1px");
  await shot("initial-home");
  const snapshot = await page.evaluate((id) => sessionStorage.getItem("priem:visit-sheets:" + id), visit.id);
  assert.ok(snapshot && !snapshot.includes(patient.name) && !snapshot.includes("Запомнить правки"));
  await page.goto(new URL("/app#visit/" + other.id, base).href);
  await expect(search).toBeVisible();
  await expect(all).toHaveCount(0);
  assert.equal((await api("/encounters/" + other.id + "/form-drafts")).length, 0);
  await page.locator(".sidebar").getByRole("button", { name: "Главная" }).click();
  await page.locator(".visit-list-row").filter({ hasText: patient.name }).first().click();
  await expect(page).toHaveURL(new URL("/app#visit/" + visit.id, base).href);
  await expect(all).toHaveCount(2);
  await expect(note).toHaveValue("Запомнить правки");
  await expect.poll(() => donor.boundingBox()).toEqual(position);
  await search.click();
  await page.keyboard.press("Escape");
  await expect(input).toHaveCount(0);
  await expect(all).toHaveCount(2);
  await page.locator(".visit-timeline-toolbar").click({ position: { x: 200, y: 15 } });
  await expect(card).toBeHidden();
  await page.locator(".visit-restore-sheets").click();
  await expect(card).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(all).toHaveCount(1);
  await expect(count).toHaveValue("8");
  let reject = true;
  await page.route("**/workspace/api/form-drafts/*", (route) => {
    if (route.request().method() === "PUT" && reject) {
      reject = false;
      return route.fulfill({ status: 503, json: { detail: "Тестовый сбой" } });
    }
    return route.continue();
  });
  await count.fill("9");
  await count.press("Escape");
  await expect(donor.getByRole("alert")).toBeVisible();
  await expect(count).toHaveValue("9");
  await donor.getByRole("button", { name: "Повторить" }).click();
  await expect(donor).toHaveAttribute("aria-busy", "false");
  await count.fill("10");
  await count.press("Escape");
  await expect(all).toHaveCount(0);
  const draft = (await drafts()).find((d) => d.form_id === "448-donations-2026");
  assert.equal((await api("/form-drafts/" + draft.id)).values.m_p0_007, "10");
  await page.reload();
  await expect(search).toBeVisible();
  await expect(all).toHaveCount(0);
  await openBoth();
  await tabs.nth(1).click({ button: "middle" });
  await expect(all).toHaveCount(1);
  await expect(count).toHaveValue("10");
  await count.fill("11");
  await donor.locator(".inline-visit-sheet-close").click();
  await expect(all).toHaveCount(0);
  assert.equal((await api("/form-drafts/" + draft.id)).values.m_p0_007, "11");

  await search.click();
  await page.getByRole("button", { name: "Протокол приёма", exact: true }).click();
  await expect(active.locator("article")).toBeVisible();
  await page.reload();
  await expect(active.locator("article")).toBeVisible();
  await active.locator(".inline-visit-sheet-move").press("Backspace");
  await expect(all).toHaveCount(0);
  console.log(
    "PASS: visit tabs, home and return, reload, layout, zoom, scroll, keyboard, middle click, save failure and retry",
  );
});

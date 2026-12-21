import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { expect, chromium } from "@playwright/test";

const base = process.env.PRIEM_TEST_URL ?? "http://127.0.0.1:8000";
const id = "visit-document-test";
const patient = { id: "p1", name: "Тестовый пациент", birth_date: "", note: "", demo: 0, encounters_count: 1 };
const card = Object.fromEntries(["complaints","duration","history","allergies","medications","research"]
  .map(key => [key, { value: "Проверка длинного содержимого. ".repeat(18), status: "confirmed", source: null }]));
const doc = { id: "protocol-test", title: "Протокол приёма", encounter_id: id, type: "protocol", version: 2, status: "draft",
  created: "2026-12-04", snapshot: { language: "ru", input_version: 1, patient, date: "2026-12-04", fields: card,
  notes: "Длинная заметка с повторяющимися строками. ".repeat(32), version_label: "Проверочный нижний колонтитул",
  profile: { doctor_name: "Тестовый врач", clinic_name: "Тестовая клиника", specialty: "Терапия",
    clinic_address: "Тестовый адрес клиники", signature_text: "Тестовая подпись" } } };
const encounter = { id, patient_id: patient.id, patient, title: "Тестовый приём", date: "2026-12-04",
  status: "draft", scenario_id: null, input_version: 1, transcript: [
    { speaker: "Врач", text: "Контрольная реплика.", time: "00:00" },
  ], card, notes: "", analysis: null, analysis_stale: false, attachments: [], documents: [doc] };
const form = { id: "form-fit-test", title: "Двухстраничный образец", code: "087/у", aliases: [], pages: 2, status_label: "Учебный" };
const draft = { id: "draft-fit-test", version: 1, template: {
  fields: [{ id: "field", page: 0, kind: "text", label: "Контрольное поле", font_size: 11,
    box: { x: .12, y: .18, width: .56, height: .09 } }],
}, values: { field: "Не закрывать лист при редактировании" }, proposals: {}, reviewed: false };

const realForm = { ...form, id: "070-2025", title: "Справка для получения путёвки", code: "070/у", pages: 1 };
const realDraft = { ...draft, id: "draft-real-070" };
const realPdf = await readFile(new URL("../../backend/app/workspace/library/files/070-2025.pdf", import.meta.url));

function testPdf() {
  const commands = "0.12 0.30 0.55 rg\n12 14 162 25 re f\n";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Count 2 /Kids [3 0 R 4 0 R] >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 360 720] /Resources << >> /Contents 5 0 R >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 380 730] /Resources << >> /Contents 5 0 R >>",
    `<< /Length ${commands.length} >>\nstream\n${commands}endstream`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objs.forEach((s, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${s}\nendobj\n`; });
  return Buffer.from(pdf + `xref\n0 6\n0000000000 65535 f \n` +
    offsets.slice(1).map(n => String(n).padStart(10, "0") + " 00000 n \n").join("") +
    `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF\n`);
}

const browser = await chromium.launch({ channel: process.env.PRIEM_TEST_CHROME ?? "chrome" });
try {
  for (const viewport of [{ width: 820, height: 615 }, { width: 1340, height: 850 }, { width: 390, height: 820 }]) {
    const page = await browser.newPage({ viewport, colorScheme: "dark", hasTouch: viewport.width < 400 });
    const mutations = [];
    await page.route(url => url.pathname.startsWith("/api/"), route => route.fulfill({ json: [] }));
    await page.route("**/workspace/api/**", route => {
      const path = new URL(route.request().url()).pathname.split("/workspace/api")[1];
      if (!["GET", "HEAD"].includes(route.request().method()) && !path.endsWith("/medical/preview")) mutations.push([route.request().method(), path]);
      if (path === "/library/" + form.id + "/file")
        return route.fulfill({ body: testPdf(), contentType: "application/pdf" });
      if (path === "/library/" + realForm.id + "/file")
        return route.fulfill({ body: realPdf, contentType: "application/pdf" });
      let data = [];
      if (path === "/auth/me") data = { id: "test", name: "Тест", username: "test", email: "fixture@example.test" };
      if (["/preferences", "/profile"].includes(path)) data = {};
      if (path === "/asr/profiles") data = [{ id: "standard", title: "Без словаря" }];
      if (path === "/asr/preference") data = { profile_id: "standard" };
      if (path === "/encounters/" + id) data = encounter;
      if (path === "/documents/" + doc.id) data = viewport.width === 820 ?
        { ...doc, snapshot: { ...doc.snapshot, fields: {}, notes: "" } } : doc;
      if (path === "/library") data = [form, realForm];
      if (path === "/library/" + form.id + "/drafts") data = [draft];
      if ([ "/form-drafts/" + draft.id, "/form-drafts/" + draft.id + "/refresh-visit" ].includes(path)) data = draft;
      if (path === "/library/" + realForm.id + "/drafts") data = [realDraft];
      if ([ "/form-drafts/" + realDraft.id, "/form-drafts/" + realDraft.id + "/refresh-visit" ].includes(path)) data = realDraft;
      return route.fulfill({ json: data });
    });
    await page.goto(base + "/app#visit/" + id);
    await expect(page.locator("p.visit-edit-surface").first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const search = page.locator(".visit-document-trigger");
    const open = async (label) => {
      await search.click();
      await page.getByRole("button", { name: label }).click();
      await expect(page.locator(".inline-visit-sheet")).toBeFocused();
    };
    await open(/Протокол приёма|Consultation record/);
    const sheet = page.locator(".inline-visit-sheet");
    const pane = sheet.locator(".inline-visit-sheet-scroll");
    const fit = async (paper) => {
      await expect.poll(async () => {
        const [p, b] = await Promise.all([paper.boundingBox(), pane.boundingBox()]);
        return !!p && !!b && p.x >= b.x - 1 && p.x + p.width <= b.x + b.width + 1 &&
          p.y >= b.y - 1 && p.y + p.height <= b.y + b.height + 1;
      }).toBe(true);
    };
    await fit(sheet.locator("article"));
    await expect(sheet.locator("article footer")).toBeInViewport();
    const enlarged = sheet.getByRole("button", { name: /Открыть документ на всю страницу|Open full-page document/ });
    const plus = sheet.getByRole("button", { name: /^(Увеличить масштаб|Zoom in)$/ });
    const minus = sheet.getByRole("button", { name: /^(Уменьшить масштаб|Zoom out)$/ });
    const back = sheet.getByRole("button", { name: /^(Вернуться к листу|Back to sheet)$/ });
    const percent = () => sheet.locator(".visit-sheet-zoom-value");
    const inlineBox = await sheet.boundingBox();
    await enlarged.click();
    await expect(sheet).toHaveAttribute("data-reading", "true");
    await expect(back).toBeFocused();
    assert.ok(await sheet.evaluate(el => el.matches(":modal")));
    const modalBox = await sheet.boundingBox();
    assert.deepEqual(modalBox, { x: 0, y: 0, width: viewport.width, height: viewport.height });
    await expect(percent()).toHaveText("100%");
    await expect(sheet.locator(".visit-sheet-reader-title")).toHaveText("Протокол приёма");
    const article = sheet.locator("article");
    const readingWidth = await article.evaluate(el => el.getBoundingClientRect().width);
    await plus.click();
    await expect(percent()).toHaveText("110%");
    await expect.poll(() => article.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(readingWidth);
    await minus.click();
    await expect(percent()).toHaveText("100%");
    await page.keyboard.press("+");
    await expect(percent()).toHaveText("110%");
    await percent().click();
    await expect(percent()).toHaveText("100%");
    assert.ok(await pane.evaluate(el => el.scrollHeight > el.clientHeight));
    const readingBox = await pane.boundingBox();
    await page.mouse.move(readingBox.x + readingBox.width / 2, readingBox.y + readingBox.height / 2);
    await pane.evaluate(el => {
      el.readerWheelSamples = [];
      el.addEventListener("scroll", () => el.readerWheelSamples.push(el.scrollTop));
    });
    const targetScroll = await pane.evaluate(el => Math.min(360, el.scrollHeight - el.clientHeight));
    await page.mouse.wheel(0, 360);
    await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBeCloseTo(targetScroll, -1);
    const samples = await pane.evaluate(el => el.readerWheelSamples);
    assert.ok(new Set(samples.filter(n => n > 0 && n < targetScroll - 2)).size >= 3, JSON.stringify(samples));
    assert.equal(await page.evaluate(() => window.scrollY), 0);
    await page.keyboard.press("Home");
    await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(0);
    await page.keyboard.press("PageDown");
    await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBeGreaterThan(40);
    if (process.env.PRIEM_TEST_SHOTS === "1") {
      await pane.evaluate(el => { el.scrollTop = 0; });
      await page.screenshot({path: `/tmp/priem-full-reader-${viewport.width}.png`});
    }
    await back.click();
    await fit(article);
    await expect(enlarged).toBeFocused();
    assert.deepEqual(await sheet.boundingBox(), inlineBox);
    const sheetBox = await sheet.boundingBox();
    assert.ok(sheetBox.y + sheetBox.height <= viewport.height + 1, JSON.stringify(sheetBox));
    if (process.env.PRIEM_TEST_SHOTS === "1") {
      await page.screenshot({path: `/tmp/priem-document-protocol-${viewport.width}.png`});
    }
    const header = sheet.getByRole("button", { name: /Переместить лист|Move sheet/ });
    const bar = await header.boundingBox();
    assert.ok(bar.width >= sheetBox.width - 80 && bar.height >= 30);
    await page.mouse.move(bar.x + 12, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.x + 72, bar.y + bar.height / 2 - 7, { steps: 8 });
    await page.mouse.up();
    const moved = await sheet.boundingBox();
    assert.ok(moved.x - sheetBox.x >= 8 && moved.y < sheetBox.y, JSON.stringify({sheetBox, moved}));
    await fit(sheet.locator("article"));
    const resize = sheet.getByRole("button", { name: /Изменить размер листа|Resize sheet/ });
    await resize.press("ArrowDown");
    await expect.poll(async () => (await sheet.boundingBox()).height).toBeGreaterThan(moved.height);
    await fit(sheet.locator("article"));
    const final = await sheet.boundingBox();
    const area = await page.locator(".inline-visit-sheet-area").boundingBox();
    assert.ok(final.x >= area.x - 1 && final.y >= area.y - 1 &&
      final.x + final.width <= area.x + area.width + 1 &&
      final.y + final.height <= area.y + area.height + 1);
    await page.keyboard.press("Delete");
    await expect(sheet).toHaveCount(0);
    await expect(search).toBeFocused();
    await open(/Протокол приёма|Consultation record/);
    await fit(sheet.locator("article"));
    await page.keyboard.press("Backspace");
    await expect(sheet).toHaveCount(0);

    await open(/Двухстраничный образец/);
    const pdf = sheet.locator("figure .pdf-page-surface");
    await expect(pdf).toHaveCount(2);
    await fit(pdf.first());
    const input = sheet.locator("[data-field-id='field'] input");
    await expect(input).toBeVisible();
    await input.focus();
    await input.evaluate(el => el.setSelectionRange(el.value.length, el.value.length));
    await page.keyboard.press("Delete");
    await expect(sheet).toBeVisible();
    await input.evaluate(el => { el.dataset.probe = "same-node"; });
    await enlarged.click();
    await expect(back).toBeFocused();
    await expect(input).toHaveAttribute("data-probe", "same-node");
    await expect(input).toHaveValue(draft.values.field);
    await expect(sheet.locator(".visit-sheet-reader-title")).toBeVisible();
    await expect(sheet.locator(".visit-sheet-reader-title")).toHaveText("087у");
    await page.emulateMedia({ reducedMotion: "reduce" });
    const nativeScroll = await pane.evaluate(el => el.dispatchEvent(new WheelEvent("wheel", {deltaY: 120, cancelable: true, bubbles: true})));
    assert.ok(nativeScroll, "Reduced motion leaves the native wheel behavior untouched");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    const originalPdfWidth = await pdf.first().evaluate(el => el.getBoundingClientRect().width);
    await plus.click();
    await expect.poll(() => pdf.first().evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(originalPdfWidth);
    await pdf.nth(1).scrollIntoViewIfNeeded();
    await expect(pdf.nth(1)).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveAttribute("data-reading", "false");
    await expect(enlarged).toBeFocused();
    await fit(pdf.first());
    await expect(input).toHaveAttribute("data-probe", "same-node");
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    if (viewport.width === 820) {
      await open(/Справка для получения путёвки/);
      const realPage = sheet.locator("figure .pdf-page-surface");
      await expect(realPage).toHaveCount(1);
      await fit(realPage);
      await enlarged.click();
      await expect(back).toBeFocused();
      await expect(realPage.locator("img")).toBeVisible();
      await expect(sheet.locator(".visit-sheet-reader-title")).toHaveText("070у");
      await expect.poll(() => realPage.locator("img").evaluate(el => el.naturalWidth)).toBeGreaterThan(0);
      if (process.env.PRIEM_TEST_SHOTS === "1") {
        await page.screenshot({path: "/tmp/priem-full-reader-070.png"});
      }
      await plus.click();
      await expect(percent()).toHaveText("110%");
      await back.click();
      await fit(realPage);
    }
    // Opening each saved blank refreshes data from the visit once. Reading,
    // zooming, resizing and dismissing must never write an edited draft.
    assert.deepEqual(mutations, (viewport.width === 820 ? [draft, realDraft] : [draft])
      .map(row => ["POST", "/form-drafts/" + row.id + "/refresh-visit"]));
    await page.close();
  }
  console.log("OK: whole-page protocol and PDF, wheel scroll, moving zoom, Escape and back, forward/mac Delete, drag, resize, preserved field editing and no unexpected writes at 390/820/1340 px");
} finally {
  await browser.close();
}

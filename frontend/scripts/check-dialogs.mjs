// Run only with synthetic patients on the isolated local backend.
import assert from "node:assert/strict";
import { chromium, expect as check } from "@playwright/test";

const base = new URL(process.env.PRIEM_CHECK_URL);
assert.equal(base.origin, "http://127.0.0.1:18947");
assert.equal(process.env.PRIEM_CHECK_ISOLATED, "1");
const expect = check.configure({ timeout: 15000 });
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const width of [1280, 390]) {
    const mobile = width === 390;
    const page = await browser.newPage({
      viewport: { width, height: mobile ? 844 : 720 },
      colorScheme: mobile ? "dark" : "light",
      hasTouch: mobile,
      serviceWorkers: "block",
      reducedMotion: mobile ? "reduce" : "no-preference",
    });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    const modal = page.locator("dialog:modal");
    const escape = () => page.keyboard.press("Escape");
    const outside = async () => {
      await expect(modal.last()).toBeVisible();
      if (mobile) await page.touchscreen.tap(3, 3);
      else await page.mouse.click(3, 3);
    };
    const nav = async (name) => {
      if (mobile) await button("Меню").click();
      await page.getByRole("navigation").getByRole("button", { name }).click();
    };
    const name = "Проверка Интерфейса " + Date.now();
    const auth = await page.request.post(
      new URL("/workspace/api/auth/login", base).href,
      {
        data: {
          username: "doctor",
          password: process.env.PRIEM_CHECK_PASSWORD,
        },
        headers: { "X-Requested-With": "priem" },
      },
    );
    assert.ok(auth.ok());
    await page.goto(new URL("/app#patients", base).href);
    const add = button("Добавить пациента");
    await add.click();
    const patientName = page.getByRole("textbox", { name: "Имя пациента" });
    await expect(patientName).toBeFocused();
    if (!mobile) {
      const area = await patientName.boundingBox();
      await page.mouse.move(area.x + 30, area.y + 15);
      await page.mouse.down();
      await page.mouse.move(3, 3, { steps: 8 });
      await page.mouse.up();
      await expect(modal).toHaveCount(1);
    }
    await button("Выбрать дату").click();
    await expect(page.locator(".date-calendar")).toBeVisible();
    await outside();
    await expect(page.locator(".date-calendar")).toHaveCount(0);
    await expect(modal).toHaveCount(1);
    await outside();
    await expect(modal).toHaveCount(0);
    await expect(add).toBeFocused();
    await add.click();
    await patientName.fill(name);
    await outside();
    await expect(button("Продолжить заполнение")).toBeFocused();
    await escape();
    await expect(patientName).toHaveValue(name);
    await page.getByLabel("Дата рождения", { exact: true }).fill("01021995");
    let failPatient = true;
    await page.route("**/workspace/api/patients", (route) => {
      if (failPatient && route.request().method() === "POST") {
        failPatient = false;
        return route.fulfill({
          status: 503,
          json: { detail: "Тестовая ошибка карточки" },
        });
      }
      return route.continue();
    });
    await button("Создать пациента").click();
    await expect(modal.locator(".toast.error")).toBeVisible();
    await button("Закрыть уведомление").click();
    await expect(patientName).toHaveValue(name);
    await button("Создать пациента").click();
    await expect(modal).toHaveCount(0);
    const row = page.locator("tr").filter({ hasText: name });
    await row.locator(".patient-actions button").click();
    await page.getByRole("menuitem", { name: "Редактировать" }).click();
    await expect(patientName).toHaveValue(name);
    await escape();
    await expect(modal).toHaveCount(0);
    await row.getByRole("button", { name: "Приём", exact: true }).click();
    await expect(page).toHaveURL(/#visit\/.+/);
    const trigger = page.locator(".visit-action-menu > summary");
    await expect(page.locator(".visit-top button")).toHaveCount(1);
    await trigger.click();
    await expect(page.locator(".visit-menu-patient")).toContainText(name);
    await page.locator(".visit-menu-patient .patient-actions button").click();
    await page.getByRole("menuitem", { name: "Редактировать" }).click();
    await button("Выбрать из картотеки").click();
    await expect(page.locator(".visit-patient-picker input")).toBeFocused();
    await escape();
    await patientName.fill(name + " Правка");
    await escape();
    await expect(button("Продолжить заполнение")).toBeVisible();
    await button("Не сохранять").click();
    await expect(trigger).toBeFocused();
    if (mobile) await page.locator(".visit-record-settings summary").click();
    const dictionary = page.locator(".speech-dictionary-trigger");
    await dictionary.click();
    await outside();
    await expect(modal).toHaveCount(0);
    await expect(dictionary).toBeFocused();
    await dictionary.click();
    await escape();
    await expect(modal).toHaveCount(0);
    if (mobile) {
      await expect(dictionary).toBeFocused();
      await escape();
      await expect(page.locator(".visit-record-settings")).not.toHaveAttribute(
        "open",
        "",
      );
    }
    await button("Открыть полный текст").click();
    await expect(button("Свернуть текст")).toBeVisible();
    await escape();
    await expect(button("Открыть полный текст")).toBeVisible();
    const search = button("Найти бланк или протокол");
    await search.click();
    await expect(modal).not.toContainText(
      /Справочник|требования|Подбор по фразам|Документ приёма/,
    );
    await expect(modal.locator("h2, h3")).toHaveCount(0);
    await expect(
      page.getByRole("searchbox", { name: "Название или номер бланка" }),
    ).toBeFocused();
    const query = modal.getByRole("searchbox");
    await modal.evaluate(async node => {
      await Promise.all(node.getAnimations().map(animation => animation.finished));
    });
    const start = await query.boundingBox();
    await query.fill("079/у");
    await expect(modal.locator('[data-form-id="079-2025"]')).toHaveCount(1);
    expect((await query.boundingBox()).y).toBeCloseTo(start.y, 0);
    await escape();
    await expect(search).toBeFocused();
    await search.click();
    await outside();
    await expect(search).toBeFocused();
    await search.click();
    await page
      .locator(".visit-document-result")
      .filter({ hasText: "Протокол приёма" })
      .first()
      .click();
    const sheet = page.locator(".inline-visit-sheet");
    await expect(sheet).toBeVisible();
    await button("Открыть документ на всю страницу").click();
    await escape();
    await expect(sheet).toHaveAttribute("data-reading", "false");
    await escape();
    await expect(sheet).toHaveCount(0);
    await nav("Протоколы");
    const doc = page.locator(".document-row").filter({ hasText: name }).first();
    await doc.click();
    await button("Удалить документ").click();
    await expect(modal).toHaveCount(2);
    await outside();
    await expect(modal).toHaveCount(1);
    await expect(button("Удалить документ")).toBeFocused();
    await button("Редактировать поля").click();
    const notes = page.getByLabel("Примечания врача", { exact: true });
    await notes.fill("Тестовая правка");
    await outside();
    await expect(modal).toHaveCount(2);
    await escape();
    await expect(notes).toHaveValue("Тестовая правка");
    await button("Вернуться к просмотру").click();
    await button("Не сохранять").click();
    await expect(page.locator(".document-viewport")).toBeVisible();
    await outside();
    await expect(modal).toHaveCount(0);
    await expect(doc).toBeFocused();
    await nav("Бланки");
    const first = page.locator(".form-title").first();
    await page.route(
      "**/workspace/api/library/*/file",
      (route) => route.fulfill({ status: 503, body: "test" }),
      { times: 1 },
    );
    await first.click();
    await modal.getByRole("button", { name: "Повторить" }).click();
    await expect(
      modal.locator(".pdf-page-surface img").first(),
    ).toHaveAttribute("src", /^blob:/);
    const source = button("Источник");
    await source.click();
    await outside();
    await expect(source).toHaveAttribute("aria-expanded", "false");
    await button("Заполнить бланк").click();
    const more = button("Другие действия с бланком");
    await more.click();
    await escape();
    await expect(more).toBeFocused();
    await expect(more).toHaveAttribute("aria-expanded", "false");
    const studio = page.locator(".form-studio");
    await expect(studio.locator(".studio-entry-tabs, .studio-entry, .studio-fields")).toHaveCount(0);
    const field = studio.locator('.pdf-edit-field :is(input[type="text"], textarea)').first();
    await expect(field).toBeVisible();
    let writes = 0;
    await page.route("**/workspace/api/form-drafts/*", async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      writes++;
      if (writes === 1)
        return route.fulfill({
          status: 503,
          json: { detail: "Тестовая ошибка записи" },
        });
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.continue();
    });
    if (mobile) await field.tap();
    const editor = mobile ? studio.locator("#studio-field-value") : field;
    if (mobile) await expect(editor).toBeFocused();
    await editor.fill("Учебный пример " + width);
    await outside();
    await expect(page.locator(".studio-error")).toBeVisible();
    await expect(field).toHaveValue("Учебный пример " + width);
    await editor.fill("Проверка " + width);
    if (mobile) {
      await escape();
      await expect(studio.locator(".studio-fields")).toHaveCount(0);
    }
    await escape();
    await expect(modal).toHaveCount(0);
    assert.equal(writes, 2);
    await expect(first).toBeFocused();
    await first.click();
    await button("Заполнить бланк").click();
    await expect(field).toHaveValue("Проверка " + width);
    await outside();
    await expect(modal).toHaveCount(0);
    assert.deepEqual(errors, []);
    console.log(
      "PASS",
      width,
      "patient, calendar, focus, search, protocol, nested dialogs, unsaved edits, form autosave failure and recovery",
    );
    await page.close();
  }
} finally {
  await browser.close();
}

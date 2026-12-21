/** Browser smoke test for corrected PDF fields. Supply an isolated temporary API, never the active workspace. */
import assert from "node:assert/strict";
import { expect, chromium } from "@playwright/test";

const base = new URL(process.env.PRIEM_CURATED_TEST_URL ?? "http://127.0.0.1:8040");
assert.equal(base.hostname, "127.0.0.1");
assert.notEqual(base.port, "8000", "Do not run this write fixture against the active workspace.");
assert.ok(process.env.PRIEM_CURATED_TEST_PASSWORD, "Set the isolated API password");
const browser = await chromium.launch({channel: "chrome"});
try {
  const page = await browser.newPage({ viewport: { width: 1080, height: 760 } });
  const api = async (path, data, method = data ? "POST" : "GET") => {
    const response = await page.request.fetch(new URL("/workspace/api" + path, base).href, {
      method, data, headers: {"X-Requested-With": "priem"},
    });
    assert.ok(response.ok(), (await response.text()).slice(0,200));
    return response.json();
  };
  await api("/auth/login",{username:"doctor",password:process.env.PRIEM_CURATED_TEST_PASSWORD});
  await api("/asr/preference",{profile_id:"standard"},"PUT");
  const patient = await api("/patients",{name:"Мария Тестовая Сергеева",birth_date:"1988-09-11"});
  const encounter = await api("/encounters",{patient_id:patient.id});
  const made = await api(`/encounters/${encounter.id}/transcript`,{
    expected_version:encounter.input_version,segments:[{speaker:"Пациент",text:"Третий день болит горло."}],
  }, "PUT");
  await page.goto(new URL("/app#visit/" + made.id, base).href);
  await page.getByRole("button",{name:/Найти бланк или протокол/}).click();
  await page.getByRole("searchbox").fill("072/у");
  await page.getByRole("button",{name:/072\/у/}).first().click();
  const sheet = page.locator(".inline-visit-sheet");
  const canvases = sheet.locator(".pdf-page-surface");
  await expect(canvases).toHaveCount(2);
  const fields = sheet.locator(".pdf-edit-field");
  const drafts = await api("/encounters/" + made.id + "/form-drafts");
  assert.equal(drafts.length,1);
  const draft = await api("/form-drafts/" + drafts[0].id);
  assert.equal(draft.template.coverage,"curated");
  const edited = draft.template.fields.filter(f => f.kind !== "protected");
  assert.equal(await fields.count(), edited.length);
  const geometries = async () => fields.evaluateAll(nodes => nodes.map(el => {
    const p = el.closest(".pdf-page-surface").getBoundingClientRect();
    const f = el.getBoundingClientRect();
    return [el.dataset.fieldId, [(f.x-p.x)/p.width,(f.y-p.y)/p.height,f.width/p.width,f.height/p.height]];
  }));
  async function checkGeometry() {
    const actual = Object.fromEntries(await geometries());
    for (const f of edited) {
      assert.ok(actual[f.id], f.id);
      for (const [i, k] of ["x","y","width","height"].entries())
        assert.ok(Math.abs(actual[f.id][i]-f.box[k]) <= .004, JSON.stringify({id:f.id,actual:actual[f.id],expected:f.box}));
    }
  }
  await checkGeometry();
  await expect(sheet.locator("[data-field-id='auto_p0_548_654'] input")).toHaveValue(patient.name);
  for (const [id, value] of Object.entries({
    cur_p0_195_483: "11", auto_p0_322_675: "сентября", cur_p0_305_483: "1988",
  })) {
    await expect(sheet.locator("[data-field-id='" + id + "'] input")).toHaveValue(value);
  }
  await expect(sheet.locator("[data-field-id='auto_p1_181_126'] :is(input,textarea)")).toHaveAttribute("placeholder","боль в горле");
  const review = sheet.locator("[data-field-id='auto_p1_181_126']");
  await expect(review.locator(".inline-pdf-question")).toBeVisible();
  await expect(review.locator(":is(input,textarea)")).toHaveValue("");
  await sheet.getByRole("button",{name:/Открыть документ на всю страницу/}).click();
  await sheet.getByRole("button",{name:/^Увеличить масштаб$/}).click();
  await expect(sheet.locator(".visit-sheet-zoom-value")).toHaveText("110%");
  await checkGeometry();
  const complaints = sheet.locator("[data-field-id='auto_p1_181_126'] :is(input,textarea)");
  await complaints.fill("Контрольное значение поля");
  await expect.poll(async () => (await api("/form-drafts/" + draft.id)).values["auto_p1_181_126"]).toBe("Контрольное значение поля");
  await page.keyboard.press("Escape");
  await checkGeometry();
  await sheet.getByRole("button",{name:/Убрать лист с экрана/}).click();
  await page.getByRole("button",{name:/Найти бланк или протокол/}).click();
  await page.getByRole("searchbox").fill("058/у");
  await page.getByRole("button",{name:/^Экстренное извещение/}).first().click();
  const yes = sheet.locator("[data-field-id='choice_p0_laboratory_confirmation_0'] input");
  const no = sheet.locator("[data-field-id='choice_p0_laboratory_confirmation_1'] input");
  await yes.check();
  await expect(yes).toBeChecked();
  await no.check();
  await expect(no).toBeChecked();
  await expect(yes).not.toBeChecked();
  const [notice] = (await api("/encounters/" + made.id + "/form-drafts"))
    .filter(x => x.form_id === "research-20261114-infection-5f18747d");
  await expect.poll(async () => (await api("/form-drafts/" + notice.id)).values["choice_p0_laboratory_confirmation_1"]).toBe(true);
  console.log(`OK: two original 072/у PDF pages, ${edited.length} editable coordinates at fit and 110%, prefill/proposal and durable inline edit`);
} finally {
  await browser.close();
}

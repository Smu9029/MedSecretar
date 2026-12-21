import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
const base = new URL(process.env.PRIEM_CHECK_URL);
assert.equal(base.origin, "http://127.0.0.1:18947");
assert.equal(process.env.PRIEM_CHECK_ISOLATED, "1");
const browser = await chromium.launch({channel: "chrome", headless: true});
try {
  const page = await browser.newPage({viewport:{width:1280,height:840}});
  const api = async (path, data, method=data?"POST":"GET") => {
    const resp = await page.request.fetch(new URL("/workspace/api"+path,base).href,{
      data,method,headers:{"X-Requested-With":"priem"}});
    assert.ok(resp.ok(),path+" "+resp.status());
    return resp.json();
  };
  await api("/auth/login",{username:"doctor",password:process.env.PRIEM_CHECK_PASSWORD});
  await api("/asr/preference",{profile_id:"standard"},"PUT");
  const p = await api("/patients",{name:"Тестова Алёна",birth_date:"2001-02-03",
    document_details:{sex:"female",snils:"00000000000"}});
  const v=await api("/encounters",{patient_id:p.id});
  await api("/encounters/"+v.id+"/transcript",{expected_version:v.input_version,
    segments:[{speaker:"Пациент",text:"Болит горло."}]},"PUT");
  await page.goto(new URL("/app#visit/"+v.id,base).href);
  const sheet=page.locator(".inline-visit-sheet[data-active=true]");
  async function open(query,id){
    await page.getByRole("button",{name:"Найти бланк или протокол"}).click();
    await page.getByRole("searchbox",{name:"Название или номер бланка"}).fill(query);
    await page.locator('[data-form-id="'+id+'"]').first().click();
    await expect(sheet.locator(".pdf-page-surface img").first()).toHaveAttribute("src",/^blob:/);
  }
  await open("088/у","088-2022");
  const hints=sheet.locator(".visit-suggestions");
  await hints.locator("summary").click();
  await expect(hints).toContainText("боль в горле");
  await hints.getByRole("button",{name:"Внести",exact:true}).click();
  await expect(hints).toHaveCount(0);
  await sheet.locator(".inline-private-review summary").click();
  const add=sheet.getByRole("button",{name:"Внести все части"});
  await expect(add).toHaveCount(4);
  await add.first().click();
  await expect(add).toHaveCount(0);
  await sheet.getByRole("button",{name:/Данные сверены/}).click();
  await expect(sheet.locator(".inline-private-review")).toHaveCount(0);
  const [draft]=await api("/encounters/"+v.id+"/form-drafts");
  const saved=await api("/form-drafts/"+draft.id);
  assert.equal(saved.values.auto_p9_110_462,"боль в горле");
  assert.equal(saved.values.manual_p1_3054_4075,true);
  assert.equal(saved.values.manual_p2_2184_6383,"00");
  await open("согласие","kalmykia-consent");
  await sheet.getByRole("button",{name:"Законный представитель",exact:true}).click();
  await sheet.locator("details.inline-private-review summary").click();
  await expect(sheet.locator("details.inline-private-review")).toContainText("Тестова Алёна");
  const review = await api("/encounters",{patient_id:p.id});
  await page.goto(new URL("/app#visit/"+review.id,base).href);
  await open("088/у","088-2022");
  await page.getByTitle("Проверить PDF").click();
  const studio = page.locator(".form-studio");
  const check = studio.getByRole("button",{name:"Проверить лист"});
  await check.click({timeout:30000});
  const hint = studio.locator(".review-hint");
  await expect(hint).toBeVisible();
  const jump = studio.getByRole("button",{name:/Поля на проверку/});
  for (let i=0; i<10 && await jump.count(); i++) {
    await jump.click();
    await expect(hint).toBeVisible();
    const group = (await hint.textContent()).includes("000 000 000 00");
    await hint.locator(group ? ".review-accept" : ".review-reject").click();
    await expect(hint).toHaveCount(0);
  }
  await expect(jump).toHaveCount(0);
  const [item] = await api("/encounters/"+review.id+"/form-drafts");
  const checked = await api("/form-drafts/"+item.id);
  assert.equal(checked.values.manual_p2_2184_6383,"00");
  assert.ok(!checked.values.manual_p1_3054_4075);
  console.log("PASS: clinical review, grouped SNILS, checkbox, consent signer, review on PDF");
} finally { await browser.close(); }

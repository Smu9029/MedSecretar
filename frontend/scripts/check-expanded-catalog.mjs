/** Only an isolated synthetic workspace, never the running doctor's app. */
import assert from "node:assert/strict";
import {chromium,expect} from "@playwright/test";
const base=new URL(process.env.PRIEM_CHECK_URL);
assert.equal(base.hostname,"127.0.0.1");
assert.ok(base.port && base.port!=="8000" && process.env.PRIEM_CHECK_ISOLATED==="1");
const browser=await chromium.launch({channel:"chrome",headless:true});
try {
  const page=await browser.newPage({viewport:{width:1280,height:840}}), files=[],errors=[];
  page.on("request",r=>files.push(r.url()));
  page.on("pageerror",e=>errors.push(e.message));
  async function api(path,data,method=data?"POST":"GET"){
    const r=await page.request.fetch(new URL("/workspace/api"+path,base).href,{data,method,headers:{"X-Requested-With":"priem"}});assert.ok(r.ok(),path+":"+r.status());return r.json();
  }
  await api("/auth/login",{username:"doctor",password:process.env.PRIEM_CHECK_PASSWORD});
  await api("/asr/preference",{profile_id:"standard"},"PUT");
  const patient=await api("/patients",{name:"Иванова Алёна Тестовна",birth_date:"2002-02-03"});
  const visit=await api("/encounters",{patient_id:patient.id});
  await page.goto(new URL("/app#visit/"+visit.id,base).href);
  const search=page.getByRole("button",{name:"Найти бланк или протокол"});
  await search.click();
  const input=page.getByRole("searchbox",{name:"Название или номер бланка"});
  await input.fill("0/78у");
  await expect(page.locator(".visit-document-picker")).not.toContainText(/Справочник|требования|Для вуза/);
  await input.press("Enter");
  await expect(input).toBeVisible();
  assert.equal(files.filter(url=>url.includes("VisitFormGuide-")||url.endsWith("/file")).length,0,"guide/PDF loaded before request");
  await input.fill("448/у");
  await page.getByRole("button",{name:/Количество донаций/}).first().click();
  const sheet=page.locator(".inline-visit-sheet[data-active=true]");
  await expect(sheet.locator(".pdf-page-surface img")).toHaveAttribute("src",/^blob:/);
  await expect(sheet.locator('[data-field-id="m_p0_002"] input')).toHaveValue(patient.name);
  assert.equal(files.filter(url=>url.endsWith("/file") && !url.includes("448-donations-2026")).length,0);
  const count=sheet.locator('[data-field-id="m_p0_007"] input');await count.fill("5"); await count.blur();
  const drafts=await api("/encounters/"+visit.id+"/form-drafts");assert.equal(drafts.length,1);
  await expect.poll(async()=>String((await api("/form-drafts/"+drafts[0].id)).values.m_p0_007)).toBe("5");
  await sheet.getByRole("button",{name:/Открыть документ на всю страницу/}).click(); await expect(sheet.getByRole("button",{name:"Вернуться к листу"})).toBeVisible();
  if(process.env.PRIEM_SCREENSHOT)await page.screenshot({path:process.env.PRIEM_SCREENSHOT});
  // A long original: exact pagination is known before rendering distant images.
  await sheet.getByRole("button",{name:"Вернуться к листу"}).click();
  await search.click();await input.fill("088/у");await page.locator("[data-document-result]").first().click();
  await sheet.getByRole("button",{name:/Открыть документ на всю страницу/}).click();
  const tiles=sheet.locator("figure[data-tile-page]");await expect(tiles).toHaveCount(13);
  await expect(tiles.first().locator("img")).toHaveAttribute("src",/^blob:/);
  assert.ok(await tiles.locator('img[src^="blob:"]').count()<13,"offscreen tail must not render eagerly");
  await tiles.last().scrollIntoViewIfNeeded();await expect(tiles.last().locator("img")).toHaveAttribute("src",/^blob:/,{timeout:15000});
  await sheet.getByRole("button",{name:"Вернуться к листу"}).click();await search.click();await input.fill("131/у");await page.locator("[data-document-result]").first().click();
  await sheet.getByRole("button",{name:/Открыть документ на всю страницу/}).click();
  await expect(tiles).toHaveCount(8);
  await expect(sheet.locator('[data-field-id="m_p0_006"] input')).toHaveValue(patient.name);
  const sourceShape=await tiles.first().locator("img").evaluate(i=>[i.naturalWidth,i.naturalHeight]);
  assert.ok(sourceShape[0]>sourceShape[1],"131/у must open as a legible landscape document");
  if(process.env.PRIEM_SCREENSHOT_131)await page.screenshot({path:process.env.PRIEM_SCREENSHOT_131});
  assert.equal(await sheet.locator("img:not([src]),img[src='']").count(),0);
  await expect(tiles.last().locator(".pdf-page-placeholder")).toBeAttached();
  await tiles.last().scrollIntoViewIfNeeded();await expect(tiles.last().locator("img")).toHaveAttribute("src",/^blob:/,{timeout:15000});
  await sheet.getByRole("button",{name:"Вернуться к листу"}).click();
  await page.route("**/workspace/api/library/radiology-359n/file",route=>route.fulfill({status:503,contentType:"text/plain",body:"synthetic fault"}));
  await search.click();await input.fill("359н");await page.locator("[data-document-result]").first().click();
  await expect(sheet.getByRole("alert").filter({hasText:"Не удалось показать бланк"})).toBeVisible({timeout:12000});
  assert.equal(await sheet.locator("img:not([src]),img[src='']").count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS: ambiguous university search, minimal search, selected PDF only, seeded donor, autosave, fullscreen reader, delayed rasterisation/scroll to p.13.");
} finally {await browser.close();}

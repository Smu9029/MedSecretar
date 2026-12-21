/** End-to-end coverage across the real visit UI. Never point at an active medical workspace. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {chromium,expect} from '@playwright/test';
const base=new URL(process.env.PRIEM_CHECK_URL||'http://invalid.test');
assert.equal(base.hostname,'127.0.0.1');assert.equal(base.port,'18947');assert.equal(process.env.PRIEM_CHECK_ISOLATED,'1');
const output=path.resolve(process.env.PRIEM_AUDIT_DIR||'../output/browser-audit');
await fs.mkdir(output,{recursive:true});
const browser=await chromium.launch({channel:'chrome',headless:true});
let bootstrap;
async function api(page,resource,data,method=data?'POST':'GET'){
 const resp=await page.request.fetch(new URL('/workspace/api'+resource,base).href,{data,method,headers:{'X-Requested-With':'priem'}});assert.ok(resp.ok(),resource+':'+resp.status());return resp.json();
}
async function audit(row,state,visit){
 const dir=path.join(output,row.id);await fs.mkdir(dir,{recursive:true});
 const ctx=await browser.newContext({storageState:state,viewport:{width:1220,height:822},acceptDownloads:true});
 const page=await ctx.newPage();page.setDefaultTimeout(12000);
 const uncaught=[];page.on('pageerror',e=>uncaught.push(String(e)));
 await ctx.addInitScript(()=>{window.print=()=>{window.top.__testPrint={pages:[...document.images].map(img=>({w:img.naturalWidth,h:img.naturalHeight,box:[parseFloat(getComputedStyle(img).width)*.75,parseFloat(getComputedStyle(img).height)*.75]}))};window.dispatchEvent(new Event('afterprint'));};});
 const result={id:row.id,title:row.short_title??row.title,code:row.code,expected:row.pages,pages:[],started:new Date().toISOString()};
 const store=async()=>{await fs.writeFile(path.join(dir,'audit.json.tmp'),JSON.stringify(result));await fs.rename(path.join(dir,'audit.json.tmp'),path.join(dir,'audit.json'));};
 let stage='open';try{
 await page.goto(new URL('/app#visit/'+visit.id,base).href);
 const search=page.getByRole('button',{name:'Найти бланк или протокол'}), sheet=page.locator('.inline-visit-sheet'), fill=page.getByRole('searchbox',{name:'Название или номер бланка'});
 async function select(){await search.click();await fill.fill(row.short_title||row.title);await page.locator('[data-form-id="'+row.id+'"]').first().click();await expect(sheet).toBeVisible();}
 await select();stage='draft';let draftId;await expect.poll(async()=>{draftId=(await api(page,'/encounters/'+visit.id+'/form-drafts')).find(r=>r.form_id===row.id)?.id;return !!draftId;}).toBe(true);
 const read=()=>api(page,'/form-drafts/'+draftId);let draft=await read();result.draft=draftId;
 // Resolve synthetic suggestions explicitly before attempting reviewed export.
 if (Object.keys(draft.proposals).length) {
   stage='suggestions';
   for (const selector of ['.inline-private-review:not(.visit-suggestions)','.visit-suggestions']) {
     const group=sheet.locator('details'+selector);
     const n=Object.values(draft.proposals).filter(p=>p.model_id===(selector==='.visit-suggestions'?'visit_review':'patient_record_review')).length; if (!n) continue;
     await group.locator('summary').click(); await expect(group.locator('li')).toHaveCount(n);
     while (await group.locator('li').count()) {
       const before=await group.locator('li').count();
       const row=group.locator('li').first();
       const add=row.getByRole('button',{name:/^Внести( все части)?$/});
       if (await add.isEnabled()) await add.click();
       else await row.getByRole('button',{name:/^(Не вносить|Пропустить все части)$/}).click();
       await expect.poll(()=>group.locator('li').count()).toBeLessThan(before);
     }
   }
   draft=await read();
   assert.deepEqual(draft.proposals,{});
 }
 const F=draft.template.fields;result.editable=F.filter(f=>f.kind!=='protected').length;result.protected=F.length-result.editable;
 assert.ok(!F.some(f=>f.kind==='protected'&&Object.hasOwn(draft.values,f.id)),'Protected field prefilled');
 await sheet.getByRole('button',{name:'Открыть документ на всю страницу'}).click();stage='zoom';
 await sheet.getByRole('button',{name:'Увеличить масштаб'}).click();await expect(sheet.locator('.visit-sheet-zoom-value')).toHaveText('110%');
 await sheet.getByRole('button',{name:'Уменьшить масштаб'}).click();await expect(sheet.locator('.visit-sheet-zoom-value')).toHaveText('100%');result.zoom=true;
 const tiles=sheet.locator('figure[data-tile-page]');await expect(tiles).toHaveCount(row.pages);
 for(let i=0;i<row.pages;i++){stage='page '+(i+1);const tile=tiles.nth(i), img=tile.locator('.pdf-page-surface img');
 await tile.scrollIntoViewIfNeeded();await expect(img).toHaveAttribute('src',/^blob:/,{timeout:16000});await img.evaluate(im=>im.decode());
 const g=await tile.evaluate(node=>{let page=node.querySelector('.pdf-page-surface'),img=page.querySelector('img'),R=page.getBoundingClientRect();const fields=[...node.querySelectorAll('.pdf-edit-field')].map(f=>{const r=f.getBoundingClientRect();return [f.dataset.fieldId,(r.x-R.x)/R.width,(r.y-R.y)/R.height,r.width/R.width,r.height/R.height,!!f.querySelector('textarea,input')];});
 const c=document.createElement('canvas');c.width=96;c.height=96;const cx=c.getContext('2d');cx.drawImage(img,0,0,96,96);const buf=cx.getImageData(0,0,96,96).data;let ink=0;for(let j=0;j<buf.length;j+=4)if(buf[j]<213)ink++;
 return {fields,img:[img.naturalWidth,img.naturalHeight],visible:Math.min(R.y+R.height,innerHeight)-Math.max(R.y,0),ink};});
 assert.ok(g.visible>1&&g.img[0]>150&&g.img[1]>150);const planned=F.filter(f=>f.page===i&&f.kind!=='protected');const actual=new Map(g.fields.map(f=>[f[0],f]));assert.equal(actual.size,planned.length,'editable DOM count '+row.id+' p'+(i+1));let max=0;for(const f of planned){const a=actual.get(f.id);assert.ok(a&&a[5],f.id);for(const [j,k]of ['x','y','width','height'].entries())max=Math.max(max,Math.abs(a[j+1]-f.box[k]));}assert.ok(max<.0045,'geometry '+max);
 await tile.screenshot({path:path.join(dir,'page-'+(i+1)+'.jpg'),type:'jpeg',quality:40,animations:'disabled',timeout:15000});result.pages.push({n:i+1,bitmap:g.img,visible:true,ink96:g.ink,fields:actual.size,protected:F.filter(f=>f.page===i&&f.kind==='protected').length,geometryMax:max});await store();
 }
 stage='edit';const candidates=F.filter(f=>f.kind!=='protected');
 // Prefer wide, free, empty synthetic text; never turn a clinical decision, signature or identifier into a made-up fact.
 const score=f=>100*(!draft.values[f.id])+80*(!f.semantic_key)+80*(['text','multiline'].includes(f.kind))+50*(f.kind==='multiline')+Math.min(10,f.box.width*10);
 const chosen=candidates.sort((a,b)=>score(b)-score(a))[0];
 if(chosen){const t=tiles.nth(chosen.page);await t.scrollIntoViewIfNeeded();await expect(t.locator('img')).toHaveAttribute('src',/^blob:/);const field=sheet.locator('[data-field-id="'+chosen.id+'"] :is(textarea,input)');
 const v=chosen.kind==='number'?'7':chosen.kind==='date'?'2026-12-11':['checkbox','underline'].includes(chosen.kind)?!draft.values[chosen.id]:'Я';
 if(typeof v==='boolean')await field.setChecked(v);else await field.fill(v);await field.blur();
 await expect.poll(async()=>(await read()).values[chosen.id],{timeout:7000}).toBe(v);result.edit={id:chosen.id,page:chosen.page+1,kind:chosen.kind,value:v};}
 stage='reopen';await sheet.getByRole('button',{name:'Вернуться к листу'}).click();
 await sheet.getByRole('button',{name:'Убрать лист с экрана'}).click();await select();
 assert.equal((await api(page,'/encounters/'+visit.id+'/form-drafts')).filter(f=>f.form_id===row.id).length,1);
 if(chosen){await sheet.getByRole('button',{name:'Открыть документ на всю страницу'}).click();const t=tiles.nth(chosen.page);await t.scrollIntoViewIfNeeded();await expect(t.locator('img')).toHaveAttribute('src',/^blob:/);const edit=sheet.locator('[data-field-id="'+chosen.id+'"] :is(textarea,input)');if(typeof result.edit.value==='boolean')assert.equal(await edit.isChecked(),result.edit.value);else await expect(edit).toHaveValue(result.edit.value);await sheet.getByRole('button',{name:'Вернуться к листу'}).click();}
 result.reopen=true;stage='review';
 await page.locator('.visit-action-menu summary').click();await page.getByRole('button',{name:'Проверить и скачать PDF'}).click();
 const studio=page.locator('.form-studio');await studio.getByRole('button',{name:'Проверить лист',exact:true}).click();
 const confirm=studio.getByRole('button',{name:'Подтвердить бланк'});await expect(confirm).toBeEnabled({timeout:45000});await confirm.click();const download=studio.getByRole('button',{name:'PDF',exact:true});await expect(download).toBeEnabled({timeout:45000});
 stage='pdf';const capture=page.waitForEvent('download',{timeout:20000});await download.click();await(await capture).saveAs(path.join(dir,'filled.pdf'));
 result.pdf=(await fs.stat(path.join(dir,'filled.pdf'))).size;assert.ok(result.pdf>500);draft=await read();assert.ok(draft.reviewed);assert.ok(!F.some(f=>f.kind==='protected'&&Object.hasOwn(draft.values,f.id)));
 stage='print';await studio.getByRole('button',{name:'Печать',exact:true}).click();await page.waitForFunction(()=>window.__testPrint,{timeout:15000});const print=await page.evaluate(()=>window.__testPrint);assert.equal(print.pages.length,row.pages);assert.ok(print.pages.every(p=>p.w>150&&p.h>150));result.print=print.pages;
 for(const [i,p]of draft.template.pages.entries()){const pw=p.width??p[0],ph=p.height??p[1];assert.ok(Math.abs(result.print[i].box[0]-pw)<1,'print width');assert.ok(Math.abs(result.print[i].box[1]-ph)<1.1,'print height');}
 assert.deepEqual(uncaught,[]);result.ok=true;
 }catch(e){result.ok=false;result.stage=stage;result.error=String(e).slice(0,1300);result.alerts=await page.getByRole('alert').allTextContents().catch(()=>[]);await page.screenshot({path:path.join(dir,'error.png')}).catch(()=>{});}
 finally{result.finished=new Date().toISOString();await store();await ctx.close();console.log(JSON.stringify({id:result.id,ok:result.ok,pages:result.pages.length,stage:result.stage,error:result.error?.slice(0,250),alerts:result.alerts?.slice(-1)}));}
}
try{
 bootstrap=await browser.newPage();await api(bootstrap,'/auth/login',{username:process.env.PRIEM_CHECK_USERNAME||'doctor',password:process.env.PRIEM_CHECK_PASSWORD});await api(bootstrap,'/asr/preference',{profile_id:'standard'},'PUT');
 const list=await api(bootstrap,'/library');assert.equal(list.length,91);assert.equal(list.reduce((s,f)=>s+f.pages,0),233);
 const who=await api(bootstrap,'/patients',{name:'Тест Каталог',birth_date:'2000-01-01'});const state=await bootstrap.context().storageState();
 let only=process.env.PRIEM_ONLY?.split(',');let done=0;for(const row of list){if(only&&!only.includes(row.id))continue;
 try{if(JSON.parse(await fs.readFile(path.join(output,row.id,'audit.json'),'utf8')).ok&&!process.env.PRIEM_FORCE)continue;}catch{}
 const visit=await api(bootstrap,'/encounters',{patient_id:who.id});await audit(row,state,visit);done++;if(Number(process.env.PRIEM_STOP||0)===done)break;
 }
}finally{await browser.close();}

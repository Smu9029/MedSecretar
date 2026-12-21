/** Independent full-leaf visible screenshot on each separately reopened synthetic visit. No clinical workspace or paper printer. */
import fs from 'node:fs/promises';import path from 'node:path';import assert from 'node:assert/strict';import {chromium,expect} from '@playwright/test';
const base=new URL(process.env.PRIEM_CHECK_URL),out=process.env.PRIEM_AUDIT_DIR;assert.equal(base.hostname,'127.0.0.1');assert.equal(base.port,'18947');assert.equal(process.env.PRIEM_CHECK_ISOLATED,'1');
const b=await chromium.launch({channel:'chrome',headless:true});
try{const ctx=await b.newContext({viewport:{width:1220,height:1570}});const pg=await ctx.newPage();pg.setDefaultTimeout(12000);
const api=async(u)=>{const r=await pg.request.get(new URL('/workspace/api'+u,base).href);assert.ok(r.ok());return r.json();};
assert.ok((await pg.request.post(new URL('/workspace/api/auth/login',base).href,{data:{username:process.env.PRIEM_CHECK_USERNAME||'doctor',password:process.env.PRIEM_CHECK_PASSWORD},headers:{'X-Requested-With':'priem'}})).ok());
for(const row of await api('/library')){const id=row.id,dir=path.join(out,id);if(process.env.PRIEM_ONLY&&!process.env.PRIEM_ONLY.split(',').includes(id))continue;
try{try{if(JSON.parse(await fs.readFile(path.join(dir,'viewport.json'),'utf8')).ok)continue;}catch{}
let a;try{a=JSON.parse(await fs.readFile(path.join(dir,'audit.json'),'utf8'));}catch{continue;}if(!a.ok)continue;
const d=await api('/form-drafts/'+a.draft);await pg.goto(new URL('/app#visit/'+d.encounter_id,base).href);await pg.getByRole('button',{name:'Найти бланк или протокол'}).click();await pg.getByRole('searchbox',{name:'Название или номер бланка'}).fill(a.title);await pg.locator('[data-form-id="'+id+'"]').first().click();const sheet=pg.locator('.inline-visit-sheet');
await sheet.getByRole('button',{name:'Открыть документ на всю страницу'}).click();const results=[];
for(const pp of a.pages){const tile=sheet.locator('figure[data-tile-page]').nth(pp.n-1),s=tile.locator('.pdf-page-surface'),im=s.locator('img');await tile.scrollIntoViewIfNeeded();await expect(im).toHaveAttribute('src',/^blob:/,{timeout:20000});await im.evaluate(img=>img.decode());
const wanted=Math.max(1360,Math.ceil((await s.boundingBox()).height)+180);if((pg.viewportSize()?.height)!==wanted)await pg.setViewportSize({width:1220,height:wanted});
await s.evaluate(el=>el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));await pg.waitForFunction(()=>true);
const v=await s.evaluate(el=>{const r=el.getBoundingClientRect();let top=0,end=innerHeight,left=0,right=innerWidth;for(let e=el.parentElement;e;e=e.parentElement){const st=getComputedStyle(e),R=e.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(st.overflowY)){top=Math.max(top,R.top);end=Math.min(end,R.bottom);}if(/auto|scroll|hidden|clip/.test(st.overflowX)){left=Math.max(left,R.left);right=Math.min(right,R.right);}}return {top:r.top,bottom:r.bottom,clipTop:top,clipBottom:end,width:r.width,height:r.height,l:r.left,r:r.right,left,right,bitmap:[el.querySelector('img').naturalWidth,el.querySelector('img').naturalHeight]};});
assert.ok(v.top>=v.clipTop-1.5&&v.bottom<=v.clipBottom+1.5&&v.l>=v.left-1.5&&v.r<=v.right+1.5,JSON.stringify(v));
await s.screenshot({path:path.join(dir,'page-'+pp.n+'.jpg'),type:'jpeg',quality:69,animations:'disabled'});results.push({page:pp.n,height:wanted,visibleWhole:true,width:v.width,displayHeight:v.height,bitmap:v.bitmap});}
await fs.writeFile(path.join(dir,'viewport.json'),JSON.stringify({ok:true,pages:results}));console.log(id,results.length);
}catch(e){console.log('FAIL',id,String(e).slice(0,500));}}
}finally{await b.close();}

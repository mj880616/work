import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { basketKindButton, openKindMenu } from './helpers/basket-kind.mjs';
// NTM1(요청 #3965, 사용자 2026-12-09 결정 "아래로 통일"): 노트 보기에서 정보 줄(폴더·#태그·+ 태그·상태·노트 날짜 — NOTE-날짜3가지)은
// 노트 종류와 상관없이 늘 본문 내용(글·사진) 아래에 온다. 차례: 본문 → 정보 줄 → 관련 → 메모 → 첨부.
// 앞에는 사진만 있는 노트에서 정보 줄이 사진 위에 먼저 나왔다(읽기 칸 틀에서 사진 칸이 정보 줄 뒤에 있었음).
// 자료는 모두 가짜(네트워크 없음).
test.use({hasTouch:true});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
const at='2026-11-28T12:11:00Z';
const png=(id,name)=>({drive_file_id:id,file_name:name,mime_type:'image/png',size_bytes:2048});
const pdf=(id,name)=>({drive_file_id:id,file_name:name,mime_type:'application/pdf',size_bytes:9000});
const note=(id,title,raw,attachments,updated)=>({id,workspace_id:'w',kind:'note',title,raw_text:raw,occurred_at:at,created_at:at,updated_at:updated,archived_at:null,ai_export_allowed:true,attachments,metadata:{},doc:null,tags:['가상태그']});
const NOTES=()=>[
 note('k-photo','사진 한 장 노트','',[png('drv_a','가상 사진.png')],'2026-11-28T12:00:00Z'),
 note('k-photos','사진 여러 장 노트',' \n',[png('drv_b1','가상 1.png'),png('drv_b2','가상 2.png')],'2026-11-27T12:00:00Z'),
 note('k-text','글 노트','글이 있는 노트',[],'2026-11-26T12:00:00Z'),
 note('k-text-photo','글과 사진 노트','글과 사진',[png('drv_c','가상 3.png')],'2026-11-25T12:00:00Z'),
 note('k-file','파일 노트','',[pdf('drv_d','가상 자료.pdf')],'2026-11-24T12:00:00Z'),
 note('k-mixed','사진과 파일 노트','',[png('drv_e1','가상 4.png'),pdf('drv_e2','가상 회의.pdf')],'2026-11-23T12:00:00Z'),
];
const KINDS=[
 {id:'k-photo',body:'[data-note-photos]'},
 {id:'k-photos',body:'[data-note-photos]'},
 {id:'k-text',body:'[data-basket-read-text]'},
 {id:'k-text-photo',body:'[data-basket-read-text]',files:true},
 {id:'k-file',body:null,files:true},
 {id:'k-mixed',body:null,files:true},
];
async function fixture(page,width){
 await page.setViewportSize({width,height:width>900?800:900});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await openHome(page);
 const rows=NOTES();
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',async r=>{
  const q=new URL(r.request().url()).searchParams;
  if(r.request().method()!=='GET')return r.fulfill({status:500,json:{}});
  if(q.get('metadata'))return r.fulfill({json:[]});
  const id=(q.get('id')||'').replace(/^eq\./,'');
  return r.fulfill({json:rows.filter(n=>(!q.get('kind')||'eq.'+n.kind===q.get('kind'))&&(!id||n.id===id)).map(x=>structuredClone(x))});
 });
 await page.route(SB+'/rest/v1/app_record_links?**',r=>r.fulfill({json:[]}));
 await page.route(SB+'/rest/v1/rpc/app_search_records',r=>r.fulfill({json:{words:[],groups:[]}}));
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/basket-files',async r=>{
  if(r.request().method()!=='GET')return r.fallback();
  return r.fulfill({status:200,contentType:'image/png',body:PNG});
 });
 await page.evaluate(()=>window.KPTURouter.go('basket'));
 await openKindMenu(page,'note');const kind=basketKindButton(page,'note');await expect(kind).toBeVisible();await kind.click();
 await expect(page.locator('[data-note-row="k-photo"]')).toBeVisible();
 return {errors};
}

for(const width of [412,1280])for(const k of KINDS){
 test(`노트 정보 줄은 본문(글·사진) 아래, 그다음 관련 → 메모 → 첨부: ${k.id} (${width})`,async({page})=>{
  const f=await fixture(page,width);
  const d=page.locator('[data-note-detail]');
  {
   await page.locator(`[data-note-row="${k.id}"]`).click();
   await expect(d).toBeVisible();
   const meta=d.locator('[data-note-meta]');
   await expect(meta).toBeVisible();
   await expect(meta).toContainText('노트 날짜');
   await expect(meta.locator('[data-note-meta-tags]')).toContainText('가상태그');
   if(k.body==='[data-note-photos]')await expect(d.locator('[data-note-photos] .diary-photo').first()).toHaveAttribute('data-state','shown');
   const box=async sel=>{const b=await d.locator(sel).boundingBox();expect(b,`${k.id} ${sel}`).not.toBeNull();return b;};
   const m=await box('[data-note-meta]');
   // 본문 내용(글 또는 사진 칸)은 정보 줄보다 위에서 끝난다.
   if(k.body){const b=await box(k.body);expect(b.y+b.height,`${k.id}: 본문 다음 정보 줄`).toBeLessThanOrEqual(m.y+1);}
   // 본문이 없는 노트(파일만)도 정보 줄 위에 본문 칸·사진 칸이 나오지 않는다(첨부는 맨 아래).
   else{await expect(d.locator('[data-basket-read-text]')).toBeHidden();await expect(d.locator('[data-note-photos]')).toBeHidden();}
   // 정보 줄 → 관련 → 메모 → 첨부.
   let last=m.y+m.height;
   for(const sel of ['[data-note-related]','[data-note-comments]','[data-note-attachments]']){
    const el=d.locator(sel);
    if(!await el.isVisible())continue;
    const b=await el.boundingBox();if(!b||b.height<1)continue;
    expect(b.y,`${k.id}: ${sel}은 앞 칸 아래`).toBeGreaterThanOrEqual(last-1);
    last=b.y+b.height;
   }
   if(k.files)await expect(d.locator('[data-note-attachments]')).toBeVisible();
  }
  expect(f.errors).toEqual([]);
 });
}

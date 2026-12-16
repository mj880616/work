import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
// RECATT-B(요청 #4422 ①): 조직 기록 줄 ⋯ [수정] 칸에서 붙은 첨부를 보고(작은 그림·이름 한 줄씩) [빼기]·[📎 첨부]로 바꾼다.
// 빼기는 [저장] 때 한 번에 반영(원본 업데이트의 첨부에서만 뗌 — Drive 파일·자료는 그대로), 더한 파일은 저장 뒤 뒤에서 올라간다, [취소]면 아무것도 안 바뀐다.
// Supabase REST·RPC·Edge 경계만 합성이고 화면은 실제 앱이다.
test.use({hasTouch:true});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const PIC={drive_file_id:'drvA',file_name:'합성 현장 사진.png',mime_type:'image/png',size_bytes:6};
const PDF={drive_file_id:'drvB',file_name:'합성 공문.pdf',mime_type:'application/pdf',size_bytes:4096};
const NEW={drive_file_id:'drvC',file_name:'새 그림.png',mime_type:'image/png',size_bytes:6};
const pasteInto=(locator,files)=>locator.evaluate((el,files)=>{const dt=new DataTransfer();for(const f of files)dt.items.add(new File([new Uint8Array([137,80,78,71,13,10])],f.name,{type:f.type}));el.focus();const ev=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});el.dispatchEvent(ev);return ev.defaultPrevented},files);

async function fixture(page,width){
 await page.setViewportSize({width,height:844});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const home=await openHome(page),s={patches:[],uploads:[],ai:0,docPatches:[],summaryCalls:0};
 const note={id:'up-1',workspace_id:'w',kind:'basket',raw_text:'',doc:null,occurred_at:'2026-10-06T01:00:00Z',created_at:'2026-10-06T01:00:00Z',updated_at:'2026-10-06T01:00:01Z',archived_at:null,ai_export_allowed:true,attachments:[PIC,PDF],metadata:{}};
 s.note=note;
 const link=()=>({id:'l1',workspace_id:'w',summary:'합성 현장 기록',origin:'record_input',note_id:'up-1',organization_id:'o',project_id:null,status:'confirmed',note:{...note,kind:'basket',title:null}});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_record_links',r=>r.request().method()==='GET'?r.fulfill({json:[link()]}):r.fallback());
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>{const q=new URL(r.request().url()).searchParams,m=r.request().method();
  if(m==='PATCH'){const body=r.request().postDataJSON();s.patches.push({query:q.get('kind'),body});if(Array.isArray(body.attachments)){note.attachments=body.attachments;note.updated_at=body.updated_at}return r.fulfill({json:[{...note}]})}
  if(m==='GET'&&q.get('id')==='eq.up-1')return r.fulfill({json:[note]});return r.fallback()});
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/basket-files',async r=>{if(r.request().method()!=='POST')return r.fallback();s.uploads.push(/name="note_id"\r\n\r\nup-1/.test(r.request().postDataBuffer()?.toString('latin1')||''));note.attachments=[...note.attachments,NEW];return r.fulfill({json:{ok:true,note_id:'up-1',attachments:note.attachments,added:['drvC']}})});
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/library-files',r=>{if(/^\{"action":"drive-auto"\}$/.test(r.request().postData()||''))return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},json:{ok:true,added:0}});return r.fallback()});
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{if(/"kind":"link_summary"/.test(r.request().postData()||''))s.ai++;return r.fulfill({json:{ok:true,summary:'합성 AI 요약임.'}})});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_basket_update_link_summary',r=>{s.summaryCalls++;return r.fallback()});
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/document-actions',r=>r.fulfill({json:{ok:true,result:'created',document:{id:'doc1',title:'새 그림'}}}));
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_documents',r=>{if(r.request().method()==='PATCH'){const b=r.request().postDataJSON();s.docPatches.push(b);return r.fulfill({json:[{id:'doc1',project_id:null,organization_id:b.organization_id,file_id:'drvC'}]})}return r.fallback()});
 await clickView(page,'team');await page.locator('[data-so-org="o"]').first().click();
 await expect(page.locator('#wdModal')).toBeVisible();
 await expect(page.locator('#wdState [data-wait]')).toHaveCount(0);
 await expect(page.locator('#wdUpdates [data-basket-link="l1"]')).toBeVisible();
 return {...home,errors,s};
}
async function openEdit(page){
 const row=page.locator('#wdUpdates [data-basket-link="l1"]');
 await row.locator('[data-basket-link-menu]').click();
 await page.locator('[data-basket-link-action="edit"]').click();
 const form=row.locator('[data-link-summary-form]');
 await expect(form).toBeVisible();
 await expect(form.locator('[data-link-files-list] [data-link-file]')).toHaveCount(2);
 return form;
}

for(const width of [412,1280]){
 test(`수정 칸에 붙은 첨부가 이름·작은 그림 자리와 [빼기]로 보이고, [취소]면 아무것도 안 바뀐다 ${width}`,async({page})=>{
  const f=await fixture(page,width);
  const form=await openEdit(page);
  await expect(form.locator('[data-link-file="drvA"] .basket-link-file-name')).toHaveText('합성 현장 사진.png');
  await expect(form.locator('[data-link-file="drvB"] .basket-link-file-name')).toHaveText('합성 공문.pdf');
  await expect(form.locator('[data-link-file="drvA"] [data-link-file-thumb]')).toHaveCount(1);
  await expect(form.locator('[data-link-files-picker] [data-basket-clip]')).toBeVisible();
  // RECATT-C(VF112b 범위 밖 발견): 숨긴 [최신 요약 확인] 단추(hidden)가 화면 CSS의 display에 이겨 보이지 않는다 — 다른 창이 요약을 바꿨을 때만 보인다.
  await expect(form.locator('[data-link-summary-current]')).toBeHidden();
  // FIX112: 수정 칸 첨부 단추는 입력 줄과 같은 아이콘만 — '첨부' 글자 없음, 단추가 44px 안, 숫자 배지는 단추 안에서 겹치지 않음.
  await expect(form.locator('[data-link-files-picker] .basket-clip-label')).toBeHidden();
  const clipBox=await form.locator('[data-link-files-picker] [data-basket-clip]').boundingBox();
  expect(clipBox.width).toBeLessThanOrEqual(44.5);expect(clipBox.height).toBeLessThanOrEqual(44.5);
  expect(await form.locator('[data-link-files-picker] [data-basket-clip]').evaluate(b=>b.scrollWidth<=b.clientWidth+1)).toBe(true);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  await form.locator('[data-link-file-remove="drvB"]').click();
  await expect(form.locator('[data-link-file="drvB"]')).toHaveAttribute('data-removed','');
  await pasteInto(form.locator('textarea'),[{name:'새 그림.png',type:'image/png'}]);
  await expect(form.locator('[data-basket-file]')).toHaveCount(1);
  await form.locator('[data-link-summary-cancel]').click();
  await expect(page.locator('#wdUpdates [data-link-summary-form]')).toHaveCount(0);
  expect(f.s.patches).toEqual([]);expect(f.s.uploads).toEqual([]);expect(f.s.summaryCalls).toBe(0);
  const again=await openEdit(page); // 다시 열어도 그대로
  await expect(again.locator('[data-link-file="drvB"]')).toHaveCount(1);
  await expect(again.locator('[data-link-file][data-removed]')).toHaveCount(0);
  await expect(again.locator('[data-basket-file]')).toHaveCount(0);
 });

 test(`빼기 + 더하기(바꾸기): [저장] 때 한 번에 반영되고 새 파일은 뒤에서 올라가며, 다시 열어도 그대로(AI 부르지 않음) ${width}`,async({page})=>{
  const f=await fixture(page,width);
  const form=await openEdit(page);
  await form.locator('[data-link-file-remove="drvB"]').click();
  await pasteInto(form.locator('textarea'),[{name:'새 그림.png',type:'image/png'}]);
  await expect(form.locator('[data-basket-file]')).toHaveCount(1);
  expect(f.s.patches).toEqual([]); // 저장 전에는 서버에 아무것도 가지 않는다
  await form.locator('[data-link-summary-save]').click();
  await expect(page.locator('#wdUpdates [data-link-summary-form]')).toHaveCount(0);
  // 빼기: 원본 업데이트(kind basket)의 첨부에서만 뗀다(Drive·자료는 건드리지 않음). 글은 그대로라 요약은 다시 저장하지 않는다.
  expect(f.s.patches.length).toBe(1);
  expect(f.s.patches[0].query).toBe('eq.basket');
  expect(f.s.patches[0].body.attachments.map(x=>x.drive_file_id)).toEqual(['drvA']);
  expect(f.s.summaryCalls).toBe(0);
  // 더한 파일은 같은 업데이트로 뒤에서 올라가고, 그 조직 자료로도 들어간다.
  await expect.poll(()=>f.s.uploads).toEqual([true]);
  await expect.poll(()=>f.s.docPatches.map(p=>p.organization_id)).toEqual(['o']);
  const row=page.locator('#wdUpdates [data-basket-link="l1"]');
  await expect(row.locator('[data-record-photo]')).toHaveCount(2); // 합성 현장 사진 + 새 그림
  await expect(row.locator('[data-record-file="drvB"]')).toHaveCount(0);
  const again=await (async()=>{await row.locator('[data-basket-link-menu]').click();await page.locator('[data-basket-link-action="edit"]').click();const fm=row.locator('[data-link-summary-form]');await expect(fm.locator('[data-link-file]')).toHaveCount(2);return fm})();
  await expect(again.locator('[data-link-file="drvA"]')).toHaveCount(1);
  await expect(again.locator('[data-link-file="drvC"]')).toHaveCount(1);
  await expect(again.locator('[data-link-file="drvB"]')).toHaveCount(0);
  expect(f.s.ai).toBe(0);
 });
}

import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
// RECATT-A(요청 #4422 ②): 조직 기록 칸에 파일만 넣으면 [넣기]를 누르는 즉시 목록 맨 위에 그 줄이 뜨고(올리는 중 표시), 올리기가 끝나면 같은 줄이 실제 기록으로 바뀐다.
// 저장 때 서버 AI 한 줄은 부르지 않는다(AI는 수정 칸의 [요약 만들기]를 누를 때만). Supabase REST·RPC·Edge 경계만 합성이고 화면은 실제 앱이다.
// 요약 요청(ai-assist kind link_summary)과 파일 한 줄 요청(library-files record_line)을 세어 저장 때 0번임을 확인한다. [요약 만들기] 단추 쪽 동작은 basket-ai-summary.spec.mjs가 지킨다.
// 올리기(basket-files)를 시험이 열어 줄 때까지 붙잡아 '올리는 중'을 눈으로 확인한다.
test.use({hasTouch:true});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const pasteInto=(locator,files)=>locator.evaluate((el,files)=>{const dt=new DataTransfer();for(const f of files)dt.items.add(new File([new Uint8Array([137,80,78,71,13,10])],f.name,{type:f.type}));el.focus();const ev=new ClipboardEvent('paste',{clipboardData:dt,bubbles:true,cancelable:true});el.dispatchEvent(ev);return ev.defaultPrevented},files);

async function fixture(page,width,{upload='gate'}={}){
 await page.setViewportSize({width,height:844});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 const home=await openHome(page),s={uploads:0,ai:0,lines:0,confirms:[],links:[],mode:upload,gate:null,open:null};
 s.gate=new Promise(r=>{s.open=r});
 const note={id:'up-1',workspace_id:'w',kind:'basket',raw_text:'',doc:null,occurred_at:'2026-10-06T01:00:00Z',created_at:'2026-10-06T01:00:00Z',updated_at:'2026-10-06T01:00:01Z',archived_at:null,ai_export_allowed:true,attachments:[{drive_file_id:'drv1',file_name:'캡처.png',mime_type:'image/png',size_bytes:6}],metadata:{}};
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/basket-files',async r=>{if(r.request().method()!=='POST')return r.fallback();s.uploads++;
  if(s.mode==='abort')return r.abort('failed');
  await s.gate;return r.fulfill({json:{ok:true,note_id:'up-1',attachments:note.attachments}})});
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/library-files',r=>{if(/^\{"action":"drive-auto"\}$/.test(r.request().postData()||''))return r.fulfill({status:200,headers:{'access-control-allow-origin':'*'},json:{ok:true,added:0}});
  if(r.request().method()!=='POST')return r.fallback();if(/name="mode"\r\n\r\nrecord_line/.test(r.request().postDataBuffer()?.toString('utf8')||''))s.lines++;return r.fulfill({json:{ok:true,line:'AI 한 줄'}})});
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{if(/"kind":"link_summary"/.test(r.request().postData()||''))s.ai++;return r.fulfill({json:{ok:true,summary:'합성 AI 요약임.'}})});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>{const q=new URL(r.request().url()).searchParams;if(r.request().method()==='GET'&&q.get('id')==='eq.up-1')return r.fulfill({json:[note]});if(r.request().method()==='POST')return r.fulfill({status:201,json:[{...note,attachments:[],raw_text:r.request().postDataJSON().raw_text}]});return r.fallback()});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_basket_confirm_links',r=>{const body=r.request().postDataJSON();s.confirms.push(body);s.links=[{id:'l1',workspace_id:'w',summary:body.p_targets[0].summary??null,note_id:'up-1',organization_id:'o',project_id:null,status:'confirmed',note:{...note,kind:'basket',title:null}}];return r.fulfill({json:{ok:true,created:1,existing:0}})});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_record_links',r=>r.request().method()==='GET'?r.fulfill({json:s.links}):r.fallback());
 await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/document-actions',r=>r.fulfill({json:{ok:true,result:'created',document:{id:'doc1',title:'캡처'}}}));
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_documents',r=>{if(r.request().method()==='PATCH'){const b=r.request().postDataJSON();return r.fulfill({json:[{id:'doc1',project_id:null,organization_id:b.organization_id,file_id:'drv1'}]})}return r.fallback()});
 await clickView(page,'team');await page.locator('[data-so-org="o"]').first().click();
 await expect(page.locator('#wdModal')).toBeVisible();
 await expect(page.locator('#wdInboxClip [data-basket-clip]')).toBeVisible();
 await expect(page.locator('#wdState [data-wait]')).toHaveCount(0);
 await expect(page.locator('#wdState')).toHaveText('');
 return {...home,errors,s};
}

for(const width of [412,1280]){
 test(`파일만 넣자마자 줄이 맨 위에 뜨고, 올리기가 끝나면 같은 줄이 실제 기록으로 바뀐다(AI 요청 0번) ${width}`,async({page})=>{
  const f=await fixture(page,width);
  await pasteInto(page.locator('#wdInboxText'),[{name:'캡처.png',type:'image/png'}]);
  await expect(page.locator('#wdInboxFiles [data-basket-file]')).toHaveCount(1);
  await page.locator('#wdInboxSave').click();
  // 올리기는 아직 끝나지 않았다(서버가 붙잡음): 그런데도 줄은 이미 있다.
  const pend=page.locator('#wdUpdates [data-wd-pend]');
  await expect(pend).toHaveCount(1);
  await expect.poll(()=>f.s.uploads).toBe(1);
  expect(f.s.confirms).toEqual([]);
  await expect(pend.locator('.basket-link-open p')).toHaveText(/^그림 1장 · /);
  await expect(pend.locator('[data-wd-pend-text]')).toHaveText(/올리는 중/);
  expect(await page.evaluate(()=>document.querySelector('#wdUpdates').firstElementChild.hasAttribute('data-wd-pend'))).toBe(true); // 맨 위
  await expect(page.locator('#wdInboxFiles [data-basket-file]')).toHaveCount(0); // 입력칸은 바로 비워진다
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  // 올리기가 끝나면 그 줄만 제자리에서 실제 기록으로 바뀐다(두 줄이 같이 보이거나 줄이 비는 때가 없다).
  const seen=[];await page.exposeFunction('kptuSeen',n=>seen.push(n));
  await page.evaluate(()=>{const box=document.querySelector('#wdUpdates');new MutationObserver(()=>window.kptuSeen(box.querySelectorAll('[data-wd-pend],[data-basket-link]').length)).observe(box,{childList:true,subtree:true})});
  f.s.open();
  const real=page.locator('#wdUpdates [data-basket-link="l1"]');
  await expect(real).toBeVisible();await expect(pend).toHaveCount(0);
  await expect(real.locator('[data-link-summary-text]')).toHaveText(/^그림 1장 · /);
  expect(seen.every(n=>n===1)).toBe(true);
  expect(await page.evaluate(()=>document.querySelector('#wdUpdates').firstElementChild.dataset.basketLink)).toBe('l1');
  // 저장 때 AI는 한 번도 부르지 않았다.
  expect(f.s.lines).toBe(0);expect(f.s.ai).toBe(0);
  expect(f.errors).toEqual([]);
 });
}

test('올리기가 실패하면 그 줄에 실패와 [다시]가 보이고, 다시 올리면 실제 기록으로 바뀐다',async({page})=>{
 const f=await fixture(page,412,{upload:'abort'});
 await pasteInto(page.locator('#wdInboxText'),[{name:'캡처.png',type:'image/png'}]);
 await page.locator('#wdInboxSave').click();
 const pend=page.locator('#wdUpdates [data-wd-pend]');
 await expect(pend).toHaveCount(1);
 await expect(pend).toHaveAttribute('data-state','failed');
 await expect(pend.locator('[data-wd-pend-text]')).toHaveText('못 올렸어요');
 f.s.mode='ok';f.s.open();
 await pend.locator('[data-wd-pend-retry]').click();
 await expect(page.locator('#wdUpdates [data-basket-link="l1"]')).toBeVisible();
 await expect(pend).toHaveCount(0);
 expect(f.s.lines).toBe(0);expect(f.s.ai).toBe(0);
});

test('글을 쓰고 파일을 붙이면 글 줄이 바로 뜨고 AI는 부르지 않는다(글 기록은 올리는 중 줄 없음)',async({page})=>{
 const f=await fixture(page,412);
 await page.locator('#wdInboxText').fill('교섭 메모');
 await pasteInto(page.locator('#wdInboxText'),[{name:'캡처.png',type:'image/png'}]);
 await page.locator('#wdInboxSave').click();
 await expect(page.locator('#wdInboxState')).toHaveText('저장했어요.');
 await expect(page.locator('#wdUpdates [data-wd-pend]')).toHaveCount(0);
 f.s.open();
 await expect.poll(()=>f.s.confirms.length).toBe(1);
 expect(f.s.lines).toBe(0);expect(f.s.ai).toBe(0);
});

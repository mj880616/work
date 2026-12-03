import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
// MEMO-노트 PR 2: app_notes also holds note/work/diary rows. The mock honours PostgREST kind filters,
// so a read that forgets kind=eq.basket would show the synthetic note row in the basket list.
const rows=[
 {id:'b1',kind:'basket',raw_text:'합성 정리함 메모',occurred_at:'2026-10-17T01:00:00Z',updated_at:'2026-10-17T01:00:00Z',ai_export_allowed:true,archived_at:null,attachments:[],metadata:{}},
 {id:'n1',kind:'note',title:'합성 노트 제목',raw_text:'NOTE_ROW_MUST_NOT_SHOW',occurred_at:'2026-10-17T02:00:00Z',updated_at:'2026-10-17T02:00:00Z',ai_export_allowed:true,archived_at:null,attachments:[],metadata:{}},
 {id:'d1',kind:'diary',journal_day:'2026-10-17',raw_text:'DIARY_ROW_MUST_NOT_SHOW',occurred_at:'2026-10-17T03:00:00Z',updated_at:'2026-10-17T03:00:00Z',ai_export_allowed:false,archived_at:null,attachments:[],metadata:{}},
];
for(const width of [390,1280]){
 test(`basket list reads kind=basket only and never shows note or diary rows ${width}`,async({page})=>{
  await page.setViewportSize({width,height:900});const errors=[],reads=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await openHome(page);
  // 홈 '오늘 사진' 칸은 홈을 그릴 때 그날 일기 행(app_notes kind=diary, journal_day)을 따로 읽는다(HOME-오늘사진빨리, #2318).
  // 그 읽기가 아래 가로채기를 건 뒤에 도착하면 정리함 목록 읽기로 잘못 세지므로, 홈 읽기가 끝난 것(사진 칸 '없음')을 먼저 본다.
  await expect(page.locator('#homeView [data-journal-photo-strip]')).toHaveAttribute('data-state','empty');
  await page.route(SB+'/rest/v1/app_notes?**',r=>{
   const q=new URL(r.request().url()).searchParams;if(r.request().method()!=='GET')return r.fulfill({status:500,json:{}});
   // FAMILY-기억알림: 맨 위 '가족 · 기억할 것' 칸은 가족 '잊지 말기' 노트(metadata->>family_list) 하나만 따로 읽는다 — 정리함 목록 읽기가 아니라 세지 않는다(빈 답).
   // FORGET-업무노트: 그 아래 '업무 · 기억할 것' 칸도 업무 노트(metadata->>work_list) 하나만 따로 읽는다 — 같은 까닭으로 세지 않는다.
   // LOCK-전용노트: 카드는 통화·텔레그램 전용 노트(metadata->>lock_origin_list)도 따로 읽는다 — 같은 까닭으로 세지 않는다.
   if(q.get('metadata->>family_list')||q.get('metadata->>work_list')||q.get('metadata->>lock_origin_list'))return r.fulfill({json:[]});
   reads.push(q.get('kind'));if(q.get('metadata'))return r.fulfill({json:[]});
   const kind=q.get('kind');return r.fulfill({json:rows.filter(n=>!kind||'eq.'+n.kind===kind).slice(Number(q.get('offset')||0))});
  });
  await page.route(SB+'/rest/v1/app_record_links?**',r=>new URL(r.request().url()).searchParams.has('note_id')?r.fulfill({json:[]}):r.fallback());
  await page.evaluate(()=>window.KPTURouter.go('basket'));
  await expect(page.locator('[data-basket-row]')).toHaveCount(1);
  await expect(page.locator('[data-basket-row-item="b1"]')).toContainText('합성 정리함 메모');
  await expect(page.locator('#basketView')).not.toContainText('NOTE_ROW_MUST_NOT_SHOW');
  await expect(page.locator('#basketView')).not.toContainText('DIARY_ROW_MUST_NOT_SHOW');
  expect(reads.length).toBeGreaterThan(0);expect(reads.every(k=>k==='eq.basket')).toBe(true);
  expect(errors).toEqual([]);
 });
}

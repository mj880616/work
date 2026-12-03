// NOTE-하위노트 뒤로가기: 하위 노트를 연 뒤 뒤로가기(브라우저·폰 앱)·Esc는 '이전 화면'인 상위 노트로, 상위 노트에서 한 번 더 하면 목록으로.
// back-closes-top.spec.mjs와 같은 방식(맨 위 한 겹 닫기). 합성 노트만. 폰 390(브라우저·앱 뒤로)·PC 1280.
import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind, openForget } from './helpers/basket-kind.mjs';
import { closeNote } from './helpers/note-close.mjs';
import { pickBasketView } from './helpers/forget-view.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const ANDROID='Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/1.0';
const P='b1000000-0000-4000-8000-000000000001', C='b1000000-0000-4000-8000-000000000002', G='b1000000-0000-4000-8000-000000000003', O='b1000000-0000-4000-8000-000000000004';
const mk=(id,title,parent)=>({id,kind:'note',title,raw_text:`${title} 본문`,occurred_at:'2026-10-05T01:00:00Z',updated_at:'2026-10-05T01:00:00Z',ai_export_allowed:true,attachments:[],metadata:{},parent_note_id:parent||null});
const noteDocs=[mk(P,'상위 시험 노트'),mk(C,'둘째 시험 노트',P),mk(G,'셋째 시험 노트',C),mk(O,'다른 시험 노트')];
const memos=[{id:'m1',kind:'basket',title:null,raw_text:'메모',occurred_at:'2026-10-05T01:00:00Z',updated_at:'2026-10-05T01:00:00Z',ai_export_allowed:true,attachments:[]}];

async function fixture(page){
 const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await openHome(page,{});
 await page.route(SB+'/rest/v1/app_notes**',r=>r.request().method()==='GET'?r.fulfill({json:new URL(r.request().url()).searchParams.get('kind')==='eq.note'?noteDocs:memos}):r.fulfill({status:403,json:{}}));
 await page.route(SB+'/rest/v1/app_record_links?**',r=>new URL(r.request().url()).searchParams.has('note_id')?r.fulfill({json:[]}):r.fallback());
 await openForget(page);await expect(page.locator('#basketView')).toBeVisible();
 await pickBasketView(page,'unclassified');
 await chooseBasketKind(page,'note');
 return errors;
}
const text=page=>page.locator('[data-note-detail] [data-basket-read-text]');
const openRow=async(page,id)=>{await page.locator(`[data-note-row="${id}"]`).click();};
const goSub=async(page,title)=>{await page.locator('[data-note-subs] .note-sub-row',{hasText:title}).click();};
const layers=page=>page.evaluate(()=>history.state?.kptuLayers?.length||0);

for(const [platform,size] of [['browser',{width:390,height:844}],['android',{width:390,height:844}],['pc',{width:1280,height:800}]])test.describe(`하위 노트 뒤로가기 (${platform})`,()=>{
 if(platform==='android')test.use({userAgent:ANDROID});
 test.use({viewport:size});
 const back=async page=>{
  if(platform!=='android'){await page.evaluate(()=>history.back());return;}
  expect(await page.evaluate(()=>window.KPTUNativeBack?.version)).toBe(3);
  expect(await page.evaluate(()=>window.KPTUNativeBack.handle())).toBe(true);
 };

 test('하위 노트에서 뒤로가기 = 상위 노트, 한 번 더 = 목록(두 단계도 한 칸씩)',async({page})=>{
  const errors=await fixture(page);
  await expect(page.locator(`[data-note-row="${C}"]`)).toHaveCount(0); // 하위 노트는 목록에 없다
  await openRow(page,P);await expect(text(page)).toContainText('상위 시험 노트 본문');
  const base=await layers(page);
  await goSub(page,'둘째 시험 노트');await expect(text(page)).toContainText('둘째 시험 노트 본문');
  expect(await layers(page)).toBe(base+1);
  await goSub(page,'셋째 시험 노트');await expect(text(page)).toContainText('셋째 시험 노트 본문');
  expect(await layers(page)).toBe(base+2);
  await back(page);await expect(text(page)).toContainText('둘째 시험 노트 본문');
  await back(page);await expect(text(page)).toContainText('상위 시험 노트 본문');
  expect(await layers(page)).toBe(base);
  await back(page);
  await expect(page.locator('[data-note-detail]')).toBeHidden();await expect(page.locator('[data-note-list]')).toBeVisible();
  expect(await page.evaluate(()=>KPTURouter.current)).toBe('basket');
  expect(errors).toEqual([]);
 });

 test('Esc도 맨 위 한 겹: 하위 노트 → 상위 노트 → 목록',async({page})=>{
  const errors=await fixture(page);
  await openRow(page,P);await goSub(page,'둘째 시험 노트');await expect(text(page)).toContainText('둘째 시험 노트 본문');
  await closeNote(page);await expect(text(page)).toContainText('상위 시험 노트 본문');
  await closeNote(page);await expect(page.locator('[data-note-detail]')).toBeHidden();await expect(page.locator('[data-note-list]')).toBeVisible();
  await expect.poll(()=>layers(page)).toBe(0);
  expect(errors).toEqual([]);
 });

 test('위 줄의 상위 노트를 눌러 올라가면 겹도 같이 줄어 뒤로가기 한 번 = 목록, 연 기록이 남지 않는다',async({page})=>{
  const errors=await fixture(page);
  await openRow(page,P);await goSub(page,'둘째 시험 노트');await goSub(page,'셋째 시험 노트');
  await expect(text(page)).toContainText('셋째 시험 노트 본문');
  await page.locator('[data-note-crumb] .note-crumb-up',{hasText:'상위 시험 노트'}).click();
  await expect(text(page)).toContainText('상위 시험 노트 본문');
  await back(page);
  await expect(page.locator('[data-note-detail]')).toBeHidden();await expect(page.locator('[data-note-list]')).toBeVisible();
  await expect.poll(()=>layers(page)).toBe(0);
  expect(errors).toEqual([]);
 });

 if(platform!=='pc')test('하위 노트를 연 채 노트 닫기(목록으로)면 모든 겹이 정리되고 뒤로가기는 홈으로',async({page})=>{
  const errors=await fixture(page);
  await openRow(page,P);await goSub(page,'둘째 시험 노트');await goSub(page,'셋째 시험 노트');
  await page.locator('[data-note-back]').click();
  await expect(page.locator('[data-note-detail]')).toBeHidden();await expect(page.locator('[data-note-list]')).toBeVisible();
  await expect.poll(()=>layers(page)).toBe(0);
  await back(page);await expect(page.locator('#homeView')).toBeVisible();
  expect(errors).toEqual([]);
 });
});

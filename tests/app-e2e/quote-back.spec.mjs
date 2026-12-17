import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { noteMenuAction } from './helpers/note-menu.mjs';
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
// QUOTEJUMP PR2(요청 4474, 사용자 결정 (B) 원래 글 옆 작은 '↩ 인용' 표시 · 뒤로 가기도 같은 길, 합성 데이터만):
// 읽는 화면에서 인용 칸을 눌러 원래 글로 가면 원래 글 바로 뒤에 '↩ 인용'이 생긴다. 그것을 누르거나 뒤로 가기를 하면 인용 칸 자리로 돌아와
// 인용 칸이 깜박이고 '↩ 인용'은 사라진다. 뒤로 가기 한 번은 인용 칸으로만(노트는 그대로 열림), 다음 뒤로 가기가 지금처럼 노트를 닫는다.
// 원래 글로 간 채 노트를 닫거나 [수정]으로 넘어가도 남는 기록 칸이 없다(뒤로 가기 한 번이 헛돌지 않음).
const ID='qabc123def';
const P=(t,marks)=>({type:'paragraph',attrs:{style:'body2'},content:marks?t:[{type:'text',text:t}]});
const FILL=Array.from({length:14},(_,i)=>P(`채움 문단 ${i+1} — 가상 모임 기록의 긴 설명 줄이 이어집니다. 화면을 한참 내려야 끝이 보이도록 같은 길이로 씁니다.`));
function store(){
 const at='2026-10-20T01:00:00Z';
 const src=P([{type:'text',text:'둘째 문단 앞말 '},{type:'text',text:'이 문장을 인용한다',marks:[{type:'quote_src',attrs:{id:ID}}]},{type:'text',text:' 뒷말'}],true);
 const quote={type:'blockquote',attrs:{src:ID},content:[P('이 문장을 인용한다')]};
 const doc={v:'ed1',doc:{type:'doc',content:[P('첫 문단은 그대로 둔다'),src,...FILL,P('끝 문단'),quote,P('인용 아래 내 생각')]}};
 return [{id:'n-qb',workspace_id:'w',kind:'note',title:'합성 인용 돌아오기 노트',raw_text:'첫 문단은 그대로 둔다',doc,occurred_at:at,created_at:at,updated_at:at,archived_at:null,ai_export_allowed:true,attachments:[],metadata:{block_edit:true}}];
}
async function fixture(page){
 const rows=store(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 await openHome(page);
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',async r=>{
  const req=r.request(),q=new URL(req.url()).searchParams;
  const pick=row=>(!q.get('kind')||'eq.'+row.kind===q.get('kind'))&&(!q.get('id')||'eq.'+row.id===q.get('id'))&&(!q.get('workspace_id')||'eq.'+row.workspace_id===q.get('workspace_id'));
  if(req.method()==='GET'){if(q.get('metadata'))return r.fulfill({json:[]});return r.fulfill({json:rows.filter(pick).slice(Number(q.get('offset')||0)).map(x=>structuredClone(x))});}
  return r.fulfill({status:500,json:{}});
 });
 await page.route(SB+'/rest/v1/app_record_links?**',r=>{const q=new URL(r.request().url()).searchParams;if(!q.has('note_id'))return r.fallback();return r.fulfill({json:[]});});
 return {errors};
}
const press=(loc,width)=>width<761?loc.tap():loc.click();
async function openNote(page,width){
 await page.evaluate(()=>window.KPTURouter.go('basket'));
 await chooseBasketKind(page,'note');
 await press(page.locator('[data-note-host] [data-note-row]').filter({hasText:'합성 인용 돌아오기 노트'}),width);
 await expect(page.locator('[data-note-detail] [data-basket-read-text] .ed-doc')).toBeVisible();
}
const inView=loc=>loc.evaluate(el=>{const r=el.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight;});
// 폰 하단바(있으면)와 겹치지 않는지: 단추 아래 끝이 하단바 위 끝보다 위.
const clearOfBar=loc=>loc.evaluate(el=>{const r=el.getBoundingClientRect();const bars=[...document.querySelectorAll('.mobile-tabbar,[data-mobile-tabbar],nav.bottom-nav,.kptu-bottom-nav')].filter(b=>b.offsetParent);return bars.every(b=>r.bottom<=b.getBoundingClientRect().top+0.5);});

for(const width of [1280,412]){
 test.describe(`${width}`,()=>{
 test.use({viewport:{width,height:800},hasTouch:width<761});
 test(`QB1 원래 글로 가면 '↩ 인용' → 누르면 인용 칸으로·깜박임·단추 사라짐 ${width}`,async({page})=>{
  const f=await fixture(page);
  await openNote(page,width);
  const read=page.locator('[data-note-detail] [data-basket-read-text]');
  const q=read.locator('blockquote.ed-quote-jump'),src=read.locator(`.ed-qsrc[data-qsrc="${ID}"]`),back=read.locator('button.ed-qback');
  await expect(back).toHaveCount(0); // 가기 전에는 없음(늘 붙는 표시가 아님)
  await q.scrollIntoViewIfNeeded();
  const entries=await page.evaluate(()=>history.length);
  await press(q,width);
  await expect.poll(()=>inView(src)).toBe(true);
  await expect(back).toHaveCount(1);await expect(back).toHaveText('↩ 인용');
  await expect(back).toHaveAttribute('aria-label','인용 칸으로 돌아가기');
  // 원래 글 바로 뒤에 붙는다.
  expect(await back.evaluate(el=>el.previousElementSibling?.matches('.ed-qsrc'))).toBe(true);
  await expect.poll(()=>inView(back)).toBe(true);
  expect(await clearOfBar(back)).toBe(true);
  expect(await page.evaluate(()=>history.length)).toBe(entries+1); // 뒤로 가기 한 칸
  // 작은 글자 단추: 노트 화면 공용 단추 모양(테두리·44px 높이)이 덮지 않는다.
  expect(await back.evaluate(el=>{const c=getComputedStyle(el);return [parseFloat(c.borderTopWidth),el.getBoundingClientRect().height<=30];})).toEqual([0,true]);
  // 한 줄 안에서 꺾이지 않는다.
  expect(await back.evaluate(el=>el.getClientRects().length)).toBe(1);
  await press(back,width);
  await expect.poll(()=>inView(q)).toBe(true);
  await expect(q).toHaveClass(/is-flash/);
  await expect(back).toHaveCount(0);
  await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toBeVisible();
  // 단추로 돌아오면 쌓은 칸도 돌려준다: 다음 뒤로 가기는 노트를 닫는 지금 길(폰) — 노트가 그대로면 헛돈 것.
  if(width<761){await page.goBack();await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toBeHidden();}
  expect(f.errors).toEqual([]);
 });
 test(`QB2 뒤로 가기도 같은 길: 한 번은 인용 칸으로(노트 그대로), 다음은 노트 닫기 ${width}`,async({page})=>{
  const f=await fixture(page);
  await openNote(page,width);
  const read=page.locator('[data-note-detail] [data-basket-read-text]');
  const q=read.locator('blockquote.ed-quote-jump'),src=read.locator(`.ed-qsrc[data-qsrc="${ID}"]`),back=read.locator('button.ed-qback');
  await q.scrollIntoViewIfNeeded();
  await press(q,width);
  await expect.poll(()=>inView(src)).toBe(true);
  await expect(back).toHaveCount(1);
  // 다른 데로 같은 다녀오기를 두 번 해도 뒤로 가기 칸은 하나.
  await q.evaluate(el=>el.scrollIntoView({block:'center'}));await press(q,width);
  await expect.poll(()=>inView(src)).toBe(true);
  await expect(back).toHaveCount(1);
  await page.goBack();
  await expect.poll(()=>inView(q)).toBe(true);
  await expect(back).toHaveCount(0);
  await expect(read).toBeVisible();
  await expect(q).toHaveClass(/is-flash/);
  if(width<761){await page.goBack();await expect(read).toBeHidden();}
  expect(f.errors).toEqual([]);
 });
 test(`QB3 원래 글로 간 채 [수정]·노트 닫기 — 남는 기록 칸 없음 ${width}`,async({page})=>{
  const f=await fixture(page);
  await openNote(page,width);
  const read=page.locator('[data-note-detail] [data-basket-read-text]');
  const q=read.locator('blockquote.ed-quote-jump'),src=read.locator(`.ed-qsrc[data-qsrc="${ID}"]`);
  const before=await page.evaluate(()=>history.length);
  await q.scrollIntoViewIfNeeded();await press(q,width);
  await expect.poll(()=>inView(src)).toBe(true);
  await expect.poll(()=>page.evaluate(()=>(history.state?.kptuLayers||[]).includes('quote-jump'))).toBe(true);
  // [수정]으로 넘어가면 '↩ 인용'은 없고, 다녀오기 칸은 돌려준다.
  await noteMenuAction(page,'data-note-edit',{width});
  await expect(page.locator('[data-note-detail] button.ed-qback')).toHaveCount(0);
  await expect.poll(()=>page.evaluate(()=>(history.state?.kptuLayers||[]).includes('quote-jump'))).toBe(false);
  expect(await page.evaluate(()=>history.length)).toBeGreaterThanOrEqual(before);
  expect(f.errors).toEqual([]);
 });
 test(`QB4 원래 글로 간 채 '‹ 노트'로 닫기 — 노트 칸과 다녀오기 칸이 함께 빠짐 ${width}`,async({page})=>{
  test.skip(width>760,'‹ 노트 단추는 폰 읽기 화면에만');
  const f=await fixture(page);
  await openNote(page,width);
  const read=page.locator('[data-note-detail] [data-basket-read-text]');
  const q=read.locator('blockquote.ed-quote-jump'),src=read.locator(`.ed-qsrc[data-qsrc="${ID}"]`);
  await q.scrollIntoViewIfNeeded();await press(q,width);
  await expect.poll(()=>inView(src)).toBe(true);
  await press(page.locator('[data-note-detail] [data-note-back]').first(),width);
  await expect(read).toBeHidden();
  await expect.poll(()=>page.evaluate(()=>(history.state?.kptuLayers||[]).filter(n=>n==='quote-jump'||n==='basket-notedoc').length)).toBe(0);
  expect(f.errors).toEqual([]);
 });
 });
}

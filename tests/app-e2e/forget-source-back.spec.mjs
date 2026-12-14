// S56-10 FORGET-원문열기·뒤로가기: 잊지 말기(정리함) 소식 줄 → 근거 원문(통화) → 뒤로가기 한 번 → 잊지 말기 같은 스크롤 자리(S71-58: 보기·거르기는 없앴다).
// 폰은 통화 상세가 router layer라 예전에는 뒤로가기를 두 번 눌러야 했다(목록 → 잊지 말기). 라우터 openFrom 한 길로 한 번에 돌아온다.
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 업무 쪽 소식 줄(통화·텔레그램, app_journal_memorable)은 잊지 말기 목록에서 없앴다 — 소식 줄 원문 열기·뒤로가기 시험은
// 그 줄과 함께 없앴다(다른 화면의 원문 열기 길 자체는 call-detail-back.spec 등이 본다). 남은 시험: 소식 표에 줄이 있어도 목록에 없고 소식 고르기(AI)를 부르지 않는다.
// 서버는 모두 흉내이고 이름·글은 지어낸 것이다.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
test.use({hasTouch:true});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const callId=n=>`60000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const nid=n=>`b0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const N=24;
const pad=n=>String(n).padStart(2,'0');
const calls=()=>Array.from({length:N},(_,i)=>({workspace_id:'w',drive_url:null,pinned_at:null,hidden_at:null,archived_at:null,project_id:null,updated_at:'2026-10-06T00:00:00Z',
  id:callId(i+1),source:'call',day:'2026-10-06',occurred_at:`2026-10-05T${pad(Math.floor(i/2))}:${pad((i%2)*30)}:00Z`,room_key:null,room_label:null,title:`가상 통화 ${i+1}`,summary:null,
  points:[`가상 내용 ${i+1}`],counterpart:null,speaker_split:false,raw_count:0,organization_id:null,raw_text:`가상 전사 ${i+1}`}));
const news=()=>Array.from({length:N},(_,i)=>({id:nid(i+1),day:'2026-10-06',source:'call',feed_item_id:callId(i+1),org_name:null,line:`가상 소식 ${i+1}`,status:'suggested',final_line:null,
  picked_at:`2026-10-06T00:${pad(i)}:00Z`,decided_at:null,app_journal_memorable_picks:{kind:'task',reason:'할 일'}}));

async function fixture(page,{width}){
  await page.setViewportSize({width,height:800});
  const items=calls(),rows=news(),ai=[];
  await openHome(page,{beforeLoad:async()=>{
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_my_features',r=>r.fulfill({json:['calls','telegram']}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_feedback',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_family_notes',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_notes',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_record_links',r=>r.fulfill({json:[]}));
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_journal_memorable',r=>r.fulfill({json:rows}));
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/ai-assist',r=>{let b=null;try{b=r.request().postDataJSON();}catch{b=null;}ai.push(b?.kind);return r.fulfill({json:{ok:true,kind:'journal_memorable',skipped:'fresh'}});});
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_feed_items',r=>{
      const q=new URL(r.request().url()).searchParams,eq=k=>q.get(k)?.startsWith('eq.')?decodeURIComponent(q.get(k).slice(3)):null;
      if(Number(q.get('offset')||0))return r.fulfill({json:[]});
      let out=items;
      if(eq('id'))out=out.filter(x=>x.id===eq('id'));
      if(eq('source'))out=out.filter(x=>x.source===eq('source'));
      const fields=(q.get('select')||'').split(',');
      return r.fulfill({json:out.map(x=>Object.fromEntries(fields.map(f=>[f,x[f]])))});
    });
    await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_feed_room_day_lines',r=>r.fulfill({json:[]}));
    for(const t of ['app_call_personal','app_call_edits','app_feed_days','app_suborganizations','app_suborganization_assignees','app_suborganization_updates'])
      await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/'+t,r=>r.fulfill({json:[]}));
  }});
  await page.evaluate(()=>window.KPTURouter.go('basket',{source:'delegated'}));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  return {ai};
}

for(const width of [412,1280])test(`${width}: 소식 표에 줄이 있어도 잊지 말기에 소식 줄·원문 ›가 없고, 소식 고르기를 부르지 않는다`,async({page})=>{
  const f=await fixture(page,{width});
  await expect(page.locator('#basketView [data-forget-section] [data-forget-empty]')).toBeVisible();
  await expect(page.locator(`#basketView [data-nbx-row^="n:"]`)).toHaveCount(0);
  await expect(page.locator('#basketView [data-forget-section] .nbx-meta-open')).toHaveCount(0);
  await expect(page.locator('#basketView [data-forget-section]')).not.toContainText('가상 소식');
  await page.waitForLoadState('networkidle');
  expect(f.ai.filter(k=>k==='journal_memorable')).toEqual([]);
});

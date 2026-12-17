import {test,expect} from '@playwright/test';
import {openHome, openQuickBox } from './helpers/home-entry.mjs';
// JOURNAL-챙길것 / AI-서버연동 S5 → HOME-업무일지홈(2026-10-30): 홈·업무일지의 '챙길 것' 상자는 화면째 없앴다. 남은 것:
// ① RADAR-AI없앰(2026-12-12 사용자 결정): 홈을 열어도 서버 찾기(ai-assist todo_radar)는 부르지 않는다(옛 D7 자동 찾기·[다시 찾기] 없앰)
// ② 홈 [하루] 카드 맨 위 '나한테 온 요청' 상자(S52-09) + 맨 아래 흐린 한 줄 '챙길 것 n · 정리 안 된 것 n ›'(누르면 정리함)
// ③ (FORGETWORK, 2026-12-14) 후보 줄은 정리함 한 목록에서도 뺐다 — 홈 숫자에도 세지 않는다.
// app_todo_candidates, app_todo_radar_state and ai-assist kind=todo_radar are mocked. Synthetic IDs and text only.
// The clock is 2026-10-06 10:00 KST (openHome). Nothing here calls a real server.
test.use({hasTouch:true});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const id=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const SRC='c0000000-0000-4000-8000-000000000101',ORG='c0000000-0000-4000-8000-000000000201';
const cand=(n,over={})=>({id:id(n),kind:'request',summary:`가상 요청 ${n}`,due:null,source_kind:'basket',source_id:SRC,source_day:'2026-10-06',evidence:`근거 ${n}`,project_id:null,organization_id:null,status:'open',task_id:null,created_at:`2026-10-06T00:0${n%10}:00Z`,decided_at:null,...over});
const resourceNoise=text=>/Failed to load resource|net::ERR_FAILED/.test(text);

async function fixture(page,{rows=[cand(1,{kind:'deadline',due:'2026-10-09',summary:'가상 의견 제출'}),cand(2,{source_kind:'org_update',organization_id:ORG,summary:'가상 조직 회신'})],tables=true,fn='ok',state={last_success_at:'2026-10-06T00:30:00Z',last_partial:false},width=1280,routes=null,query=''}={}){
 await page.setViewportSize({width,height:900});
 const f=await openHome(page,{query,features:[]});
 // Calls are counted only from the reloaded page; the first page (before these routes) may still be finishing.
 let armed=false;
 const db={rows:structuredClone(rows),state:structuredClone(state)},calls={ai:[],patch:[],reads:[]},errors=[],queue=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!resourceNoise(m.text()))errors.push(m.text());});
 const missing=route=>route.fulfill({status:404,json:{code:'PGRST205',message:"Could not find the table 'public.x' in the schema cache"}});
 await page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/app_todo_candidates',async route=>{
  if(!tables)return missing(route);
  const req=route.request(),q=new URL(req.url()).searchParams,method=req.method();
  const hit=()=>db.rows.filter(r=>[...q.entries()].every(([k,v])=>{
   if(['select','order','limit'].includes(k))return true;
   if(k==='or'){const since=(v.match(/decided_at\.gte\."?([^",)]+)/)||[])[1];return r.status==='open'||(!!r.decided_at&&!!since&&r.decided_at>=since);}
   const [op,...rest]=v.split('.'),val=rest.join('.'),cell=String(r[k]);
   if(k==='workspace_id')return true;
   return op==='eq'?cell===val:op==='in'?val.replace(/^\(|\)$/g,'').split(',').includes(cell):op==='gte'?cell>=val:op==='lte'?cell<=val:true;}));
  if(method==='GET'){calls.reads.push(Object.fromEntries([...q.keys()].map(k=>[k,q.getAll(k).join('&')])));return route.fulfill({json:hit()});}
  if(method==='PATCH'){const body=req.postDataJSON(),h=hit();calls.patch.push({query:Object.fromEntries(q),body});for(const r of h)Object.assign(r,body);return route.fulfill({json:h.map(r=>({id:r.id,status:r.status,task_id:r.task_id,decided_at:r.decided_at}))});}
  return route.fulfill({status:405,json:{}});
 });
 await page.route(SB+'/functions/v1/ai-assist',async route=>{
  if(route.request().method()!=='POST')return route.fulfill({status:204});
  const body=route.request().postDataJSON();if(armed)calls.ai.push(body);
  if(fn==='missing')return route.fulfill({status:404,json:{code:'NOT_FOUND',message:'Requested function was not found'}});
  // Queued replies answer [다시 찾기] only; the automatic first look of the day always gets the default.
  const next=body.mode==='again'?queue.shift():null;
  if(next)return route.fulfill(next);
  if(body.mode==='auto')return route.fulfill({json:{ok:true,kind:'todo_radar',skipped:true,checked_at:db.state?.last_success_at??null,partial:db.state?.last_partial===true}});
  return route.fulfill({json:{ok:true,kind:'todo_radar',added:0,found:0,partial:false,checked_at:'2026-10-06T01:00:00Z',promises:[]}});
 });
 await routes?.(); // extra routes (after the home's catch-all, so they win)
 // The home starts before these routes exist; start again from a fresh page so every radar read hits them.
 page.once('framenavigated',()=>{armed=true;});
 await page.reload();await openQuickBox(page);await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:20000});
 return {...f,db,calls,errors,queue};
}
// S52-20 HOME-잊지말기한목록: 후보 줄은 정리함 한 목록(forget-list.js)의 같은 줄 — 텔레그램 요청·챙길 것·가족·업데이트가 함께.
const inbox=page=>page.locator('#basketView [data-forget-section]');
const openInbox=async page=>{await page.evaluate(()=>window.KPTURouter.go('basket'));await expect(page.locator('#basketView')).toBeVisible();await expect(inbox(page)).toBeVisible();};
const noWideScroll=page=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);


// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 업무 쪽 잊지 말기 제안(후보 표 app_todo_candidates의 AI 제안·텔레그램 요청)은 홈 숫자·잊지 말기 목록에서
// 읽지도 그리지도 않는다. 후보 줄의 버튼·되돌리기·출처 열기·텔레그램 방 이름 시험은 그 줄과 함께 없앴다(이미 쌓인 줄은 서버 표에 보존).
for(const width of [412,884,1440])test(`home: opening home never asks the server to find (no todo_radar), and open candidates neither count nor show ${width}`,async({page},info)=>{
 const f=await fixture(page,{width,routes:()=>page.route(u=>u.origin===SB&&u.pathname==='/rest/v1/rpc/app_my_features',r=>r.fulfill({json:['telegram']})),rows:[cand(1,{kind:'deadline',due:'2026-10-09',summary:'가상 의견 제출'}),cand(2,{source_kind:'org_update',organization_id:ORG,summary:'가상 조직 회신'}),cand(3,{source_kind:'telegram',source_id:id(301),summary:'가상 나한테 온 요청'})]});
 await expect(page.locator('#homeView')).toBeVisible();
 const radarCalls=()=>f.calls.ai.filter(c=>c.kind==='todo_radar');
 await page.waitForTimeout(500);expect(radarCalls()).toEqual([]);
 // STAB122: 'networkidle'(0.5초 동안 요청 0개)은 홈이 늦게 여는 요청이 이어지면 끝내 오지 않아 30초를 넘겼다(merge 줄 실패).
 // 기다릴 것은 '홈이 잊지 말기 숫자를 다 셌다'이다 — 그 값의 주인(home-asks.js)이 셈을 받았는지 본다(legend-and-titles와 같은 길).
 await expect.poll(()=>page.evaluate(async()=>(await import('/app/home-asks.js')).homeAsksKnown()),{message:'홈 잊지 말기 숫자를 셈'}).toBe(true);
 // 처리 전 후보 셋이 있어도 메뉴 '홈' 표시에 세지 않는다(미분류 업데이트 0 → 표시 없음).
 await expect(page.locator('#appView')).not.toHaveAttribute('data-home-asks',/.*/);
 await expect(page.locator('#homeView [data-journal-radar],#homeView [data-home-card="radar"],#homeView [data-radar-row]')).toHaveCount(0);
 expect(await noWideScroll(page)).toBe(true);
 await page.screenshot({path:info.outputPath(`home-summary-${width}.png`)});
 await openInbox(page);
 await expect(inbox(page).locator('[data-nbx-row^="c:"],[data-forget-src="todo"],[data-forget-src="telegram"]')).toHaveCount(0);
 await expect(inbox(page)).not.toContainText('가상 나한테 온 요청');
 await page.evaluate(()=>window.KPTURouter.go('home'));
 await expect(page.locator('#homeView')).toBeVisible();
 await page.waitForTimeout(300);
 expect(radarCalls()).toEqual([]);
 expect(f.calls.patch).toEqual([]);expect(f.errors).toEqual([]);
});

test('home: a candidate table that is not applied counts as 0; nothing else breaks',async({page})=>{
 const f=await fixture(page,{tables:false});
 await expect(page.locator('#homeView [data-journal-schedule]')).toBeVisible();
 await page.waitForTimeout(300);
 // STAB122: 'networkidle' 대신 홈이 잊지 말기 숫자를 다 셌는지(표가 없으면 0으로 셈)를 기다린다 — 위 시험과 같은 까닭.
 await expect.poll(()=>page.evaluate(async()=>(await import('/app/home-asks.js')).homeAsksKnown()),{message:'홈 잊지 말기 숫자를 셈'}).toBe(true);
 await expect(page.locator('#appView')).not.toHaveAttribute('data-home-asks',/.*/);
 expect(f.errors).toEqual([]);
});

// RADAR-AI없앰(2026-12-12 사용자 결정): 잊지 말기 ↻(다시 찾기)는 단추·상자째 없다.
test('잊지 말기: no ↻ (다시 찾기) button and no todo_radar call',async({page})=>{
 const f=await fixture(page);
 await openInbox(page);
 await expect(page.locator('[data-sf-tools="forget"],[data-inbox-find]')).toHaveCount(0);
 await page.waitForTimeout(300);
 expect(f.calls.ai.filter(a=>a.kind==='todo_radar')).toEqual([]);
 expect(f.errors).toEqual([]);
});

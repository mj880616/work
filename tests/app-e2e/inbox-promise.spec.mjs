import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {openForget} from './helpers/basket-kind.mjs';

// INBOX-상대약속 → RADAR-AI없앰(2026-12-12 사용자 결정): 찾기(ai-assist todo_radar)가 돌려주던 상대 약속 줄(저장 안 함, [원장으로])은
// 찾기를 더 부르지 않아 없앴다. 잊지 말기 목록에는 그 줄이 없고, 화면은 찾기를 부르지 않는다. FORGETWORK부터 쌓인 AI 제안 줄(후보 표)도 보이지 않는다.
// 통화·텔레그램 소식의 상대 약속 줄도 FORGETWORK(2026-12-14)로 잊지 말기 목록에서 뺐다. Supabase REST·ai-assist는 흉내.
test.use({hasTouch:true,permissions:['clipboard-read','clipboard-write']});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',SRC='c0000000-0000-4000-8000-000000000101';
const cand={id:'c0000000-0000-4000-8000-000000000001',kind:'request',summary:'합성 챙길 것 하나',due:null,source_kind:'basket',source_id:SRC,source_day:'2026-10-06',evidence:'근거',project_id:null,organization_id:null,status:'open',task_id:null,decided_at:null,created_at:'2026-10-06T01:00:00Z'};
const promise={summary:'상대 측 자료 송부 약속',due:'2026-10-10',evidence:'보내기로 함',source_kind:'meeting',source_id:'c0000000-0000-4000-8000-000000000050',source_day:'2026-10-05'};

for(const width of [390,1280])test(`잊지 말기 목록: 찾기가 돌려주던 상대 약속 줄 없음, 찾기 부름 0번, AI 제안 줄도 없음 ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});
 await openHome(page);
 const errors=[],writes=[],ai=[];
 page.on('pageerror',e=>errors.push(e.message));page.on('console',e=>{if(e.type()==='error'&&!/Failed to load resource|net::ERR_FAILED/.test(e.text()))errors.push(e.text());});
 await page.route(SB+'/rest/v1/app_todo_candidates*',async route=>{
  const m=route.request().method();
  if(m==='GET'){const st=new URL(route.request().url()).searchParams.get('status')||'';return route.fulfill({json:st.startsWith('in.')?[]:[cand]});}
  writes.push(m);return route.fulfill({status:403,json:{message:'시험에서 막음'}});
 });
 await page.route(SB+'/functions/v1/ai-assist',async route=>{
  if(route.request().method()!=='POST')return route.fulfill({status:204});
  ai.push(route.request().postDataJSON()?.kind);
  return route.fulfill({json:{ok:true,kind:'todo_radar',added:0,found:0,partial:false,checked_at:'2026-10-06T01:00:00Z',promises:[promise]}});
 });
 await page.reload();await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/,{timeout:20000});
 await openForget(page);
 await expect(page.locator('#basketView')).toBeVisible();
 // FORGETWORK(2026-12-14 사용자 결정, 요청 4411): 쌓인 AI 제안 줄(후보 표)도 잊지 말기 목록에 그리지 않는다.
 await expect(page.locator('#basketView [data-forget-section] [data-forget-src="todo"]')).toHaveCount(0);
 await page.waitForTimeout(300);
 await expect(page.locator('#basketView [data-inbox-promise]')).toHaveCount(0);
 await expect(page.locator('#basketView')).not.toContainText('상대 측 자료 송부 약속');
 expect(ai.filter(k=>k==='todo_radar')).toEqual([]);
 expect(writes).toEqual([]);expect(errors).toEqual([]);
});

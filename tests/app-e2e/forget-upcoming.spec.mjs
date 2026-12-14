// FW111-4a FORGETWORK ④-a(요청 #4411, 사용자 결정 2026-12-14): 잊지 말기 '다가오는 것' 묶음 — 일정 준비(하루 전 아침부터) + 곧 기한 할 일, 홈 숫자.
// - 업무 달력만, 반복 회의·하루 종일 일정은 뺀다. [준비됨]을 누르면 줄이 사라지고 화면을 나갔다 들어와도·새로 고쳐도·다른 기기에서도 그대로.
// - FW112: 표시는 서버 화면 기억 view_prefs.upcoming_done(일정 id 해시·날짜만, 제목 없음)에 둔다. DB 적용 전(쓰기 400)에는 이번 접속만 기억.
//   서버·글은 모두 지어낸 것, AI 호출 없음.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {leftoverDeviceKeys,installViewPrefsServer} from './helpers/view-prefs-server.mjs';
import {OPERATOR_REPORT_CALENDAR} from '../org-order-fixture.mjs'; // 기본 계정의 업무 달력 이름(고정 시험 자료)
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const NOW='2026-12-14T00:00:00Z'; // 한국 시간 12/14 09:00 — 하루 전 아침
const ev=(id,over={})=>({id,title:`가상 회의 ${id}`,start:'2026-12-15T10:00:00+09:00',end:'2026-12-15T11:00:00+09:00',allDay:false,recurring:false,calendarId:'work',...over});
const events=(extra=[])=>[...extra,ev('ev1'),ev('rec',{recurring:true}),ev('day',{allDay:true,start:'2026-12-15',end:'2026-12-16'}),ev('own',{calendarId:'own'}),ev('far',{start:'2026-12-20T10:00:00+09:00',end:'2026-12-20T11:00:00+09:00'})];
const oldTask={id:'t1',taskListId:'@default',taskListTitle:'내 할 일',title:'가상 비교표 정리',notes:'',due:'2026-12-15T00:00:00.000Z',status:'needsAction',completed:null,updated:'2026-12-02T03:00:00.000Z'};
const newTask={...oldTask,id:'t2',title:'가상 방금 만든 일',updated:'2026-12-13T03:00:00.000Z'};
async function open(page,{width,now=NOW,saved=null,refuse=false,extra=[]}={}){
  await page.setViewportSize({width,height:900});
  const h=await openHome(page,{now,beforeLoad:async()=>{
    // 같은 흉내 서버에 저장된 값(다른 기기에서 누른 것)·DB 적용 전(이 칸 쓰기 400)을 더한다.
    const server=await installViewPrefsServer(page,saved);if(refuse)server.denyKeys=['upcoming_done'];
    await page.addInitScript(()=>{window.__upRejected=[];addEventListener('kptu:view-prefs-rejected',e=>window.__upRejected.push(...(e.detail?.paths||[])));});
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/google-calendar',r=>{const a=new URL(r.request().url()).searchParams.get('action');return r.fulfill({json:a==='events'?{events:events(extra)}:{connected:true,selected:['work','own'],calendars:[{id:'work',summary:OPERATOR_REPORT_CALENDAR},{id:'own',summary:'개인'}],colors:{}}})});
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/google-tasks'&&new URL(u).searchParams.get('action')==='tasks',r=>r.fulfill({json:{tasks:[oldTask,newTask],pending_scope:'all'}}));
  }});
  return h;
}
const goBasket=async page=>{await page.evaluate(()=>window.KPTURouter.go('basket'));await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();};
const group=page=>page.locator('#basketView [data-forget-section] [data-nbx-group="upcoming"]');
const rows=page=>group(page).locator('.nbx-item');

for(const width of [412,1280])test(`${width}px: 업무 달력의 내일 일정 + 곧 기한 할 일만 '다가오는 것'에, 반복·하루 종일·다른 달력·먼 날짜·방금 만든 할 일은 없다`,async({page})=>{
  await open(page,{width});await goBasket(page);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 2');
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toContainText('할 일 · 가상 비교표 정리'); // 시각 순: 기한 날 0시 → 10시 일정
  await expect(rows(page).nth(1)).toContainText('내일 10:00 가상 회의 ev1');
  await expect(rows(page).nth(1).locator('[data-nbx-act]')).toHaveText(['준비됨','알림 끄기']);
  await expect(rows(page).nth(0).locator('[data-nbx-act]')).toHaveText(['했음','기한 바꾸기']);
  await expect(page.locator('#appView')).toHaveAttribute('data-home-asks','2'); // 홈 숫자와 같은 수
});
test('일정 준비 줄은 하루 전 아침 6시 전에는 아직 없다(할 일 줄만)',async({page})=>{
  await open(page,{width:1280,now:'2026-12-13T20:59:00Z'}); // 한국 12/14 05:59 — 내일(12/15) 일정이지만 아직 아침 전
  await goBasket(page);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 1');
  await expect(group(page)).not.toContainText('가상 회의 ev1');
});
test('일정 준비 줄은 하루 전 아침 6시 정각부터 보인다',async({page})=>{
  await open(page,{width:1280,now:'2026-12-13T21:00:00Z'}); // 한국 12/14 06:00 정각
  await goBasket(page);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 2');await expect(group(page)).toContainText('가상 회의 ev1');
});
const DONE_RE=/^d:[0-9a-z]{8}:2026-12-15$/;
for(const width of [412,1280])test(`${width}px: [준비됨]을 누르면 줄이 사라지고, 다른 화면에 갔다 와도·새로 고쳐도 그대로·홈 숫자도 줄어든다(서버 저장, 기기 저장 없음)`,async({page})=>{
  const h=await open(page,{width});await goBasket(page);
  await rows(page).nth(1).getByRole('button',{name:'준비됨'}).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 1');
  // 서버 화면 기억에 열쇠 하나(일정 id 해시·날짜) — 제목·id 원문은 없다.
  await expect.poll(()=>h.prefs.value?.upcoming_done).toEqual([expect.stringMatching(DONE_RE)]);
  expect(JSON.stringify(h.prefs.value)).not.toMatch(/가상|ev1/);
  await page.evaluate(()=>window.KPTURouter.go('home'));
  await expect(page.locator('#appView')).toHaveAttribute('data-home-asks','1');
  await goBasket(page);
  await expect(rows(page)).toHaveCount(1);await expect(group(page)).not.toContainText('가상 회의 ev1');
  await page.reload();await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/);
  await expect(page.locator('#appView')).toHaveAttribute('data-home-asks','1');
  await goBasket(page);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 1');
  await expect(group(page)).not.toContainText('가상 회의 ev1');
  expect(await leftoverDeviceKeys(page)).toEqual([]);
});
test('다른 기기(같은 서버 값)에서도 준비됨 일정은 없다, 지난 날짜 표시는 다음 표시 때 저절로 지운다',async({page})=>{
  const first=await open(page,{width:1280});await goBasket(page);
  await rows(page).nth(1).getByRole('button',{name:'준비됨'}).click();
  await expect.poll(()=>first.prefs.value?.upcoming_done?.length).toBe(1);
  const mark=first.prefs.value.upcoming_done[0],stale='o:0a1b2c3d:2026-12-01'; // 지난 날짜 표시(지어낸 열쇠)
  const other=await page.context().newPage();
  const h=await open(other,{width:412,saved:{upcoming_done:[stale,mark]},extra:[ev('ev2',{start:'2026-12-15T14:00:00+09:00',end:'2026-12-15T15:00:00+09:00'})]});
  await goBasket(other);
  await expect(group(other).locator('> details > summary')).toHaveText('다가오는 것 2'); // 할 일 + 14시 일정, 준비됨 ev1은 없다
  await expect(group(other)).not.toContainText('가상 회의 ev1');
  await expect(other.locator('#appView')).toHaveAttribute('data-home-asks','2');
  await rows(other).nth(1).getByRole('button',{name:'알림 끄기'}).click();
  await expect(rows(other)).toHaveCount(1);
  await expect.poll(()=>h.prefs.value?.upcoming_done).toEqual([mark,expect.stringMatching(/^o:[0-9a-z]{8}:2026-12-15$/)]); // 12/01 열쇠는 빠짐
  await other.close();
});
test('DB 적용 전(서버가 칸을 거절)에도 오류 없이 이번 접속 동안은 사라진 채, 새로 고치면 다시 보인다',async({page})=>{
  const h=await open(page,{width:1280,refuse:true});await goBasket(page);
  await rows(page).nth(1).getByRole('button',{name:'준비됨'}).click();
  await expect(rows(page)).toHaveCount(1);
  await expect.poll(()=>page.evaluate(()=>window.__upRejected)).toContain('upcoming_done'); // 저장 시도가 거절된 뒤에도 그대로인지 본다
  await expect(rows(page)).toHaveCount(1);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 1');
  expect(h.prefs.value?.upcoming_done).toBeUndefined();
  await page.reload();await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/);await goBasket(page);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 2');
  expect(await leftoverDeviceKeys(page)).toEqual([]);
});
test('[알림 끄기]도 그 일정 줄을 뺀다',async({page})=>{
  await open(page,{width:1280});await goBasket(page);
  await rows(page).nth(1).getByRole('button',{name:'알림 끄기'}).click();
  await expect(rows(page)).toHaveCount(1);
});

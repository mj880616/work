// FW111-4a FORGETWORK ④-a(요청 #4411, 사용자 결정 2026-12-14): 잊지 말기 '다가오는 것' 묶음 — 일정 준비(하루 전 아침부터) + 곧 기한 할 일, 홈 숫자.
// - 업무 달력만, 반복 회의·하루 종일 일정은 뺀다. [준비됨]을 누르면 줄이 사라지고 화면을 나갔다 들어와도 이번 접속에서는 그대로.
// - 표시는 이번 접속만 기억한다(서버 칸은 DB 변경이 필요해 제안으로 남김). 서버·글은 모두 지어낸 것, AI 호출 없음.
import {test,expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {leftoverDeviceKeys} from './helpers/view-prefs-server.mjs';
import {OPERATOR_REPORT_CALENDAR} from '../org-order-fixture.mjs'; // 기본 계정의 업무 달력 이름(고정 시험 자료)
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const NOW='2026-12-14T00:00:00Z'; // 한국 시간 12/14 09:00 — 하루 전 아침
const ev=(id,over={})=>({id,title:`가상 회의 ${id}`,start:'2026-12-15T10:00:00+09:00',end:'2026-12-15T11:00:00+09:00',allDay:false,recurring:false,calendarId:'work',...over});
const events=()=>[ev('ev1'),ev('rec',{recurring:true}),ev('day',{allDay:true,start:'2026-12-15',end:'2026-12-16'}),ev('own',{calendarId:'own'}),ev('far',{start:'2026-12-20T10:00:00+09:00',end:'2026-12-20T11:00:00+09:00'})];
const oldTask={id:'t1',taskListId:'@default',taskListTitle:'내 할 일',title:'가상 비교표 정리',notes:'',due:'2026-12-15T00:00:00.000Z',status:'needsAction',completed:null,updated:'2026-12-02T03:00:00.000Z'};
const newTask={...oldTask,id:'t2',title:'가상 방금 만든 일',updated:'2026-12-13T03:00:00.000Z'};
async function open(page,{width,now=NOW}={}){
  await page.setViewportSize({width,height:900});
  const h=await openHome(page,{now,beforeLoad:async()=>{
    await page.route(u=>u.origin===SB&&u.pathname==='/functions/v1/google-calendar',r=>{const a=new URL(r.request().url()).searchParams.get('action');return r.fulfill({json:a==='events'?{events:events()}:{connected:true,selected:['work','own'],calendars:[{id:'work',summary:OPERATOR_REPORT_CALENDAR},{id:'own',summary:'개인'}],colors:{}}})});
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
for(const width of [412,1280])test(`${width}px: [준비됨]을 누르면 줄이 사라지고, 다른 화면에 갔다 와도 그대로·홈 숫자도 줄어든다(기기 저장 없음)`,async({page})=>{
  await open(page,{width});await goBasket(page);
  await rows(page).nth(1).getByRole('button',{name:'준비됨'}).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(group(page).locator('> details > summary')).toHaveText('다가오는 것 1');
  await page.evaluate(()=>window.KPTURouter.go('home'));
  await expect(page.locator('#appView')).toHaveAttribute('data-home-asks','1');
  await goBasket(page);
  await expect(rows(page)).toHaveCount(1);await expect(group(page)).not.toContainText('가상 회의 ev1');
  expect(await leftoverDeviceKeys(page)).toEqual([]);
});
test('[알림 끄기]도 그 일정 줄을 뺀다',async({page})=>{
  await open(page,{width:1280});await goBasket(page);
  await rows(page).nth(1).getByRole('button',{name:'알림 끄기'}).click();
  await expect(rows(page)).toHaveCount(1);
});

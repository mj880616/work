import { appOrigin } from './helpers/test-origin.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
import { test, expect } from '@playwright/test';
import { enterLogin } from './helpers/login-entry.mjs';
import { signInWithSession } from './helpers/session-login.mjs';

const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const user={id:'design-system-user',email:'design-system@example.org',user_metadata:{display_name:'Design QA'}};
const workspace={id:'design-system-workspace',slug:'design-system',name:'웹2'};

async function mockApp(page){
  await page.route(`${SB}/**`,async route=>{
    const url=new URL(route.request().url());
    const path=url.pathname;
    const ok=data=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data??null)});
    if(path==='/auth/v1/token')return ok({access_token:'design-access',refresh_token:'design-refresh',expires_in:3600,expires_at:Math.floor(Date.now()/1000)+3600,user});
    if(path==='/auth/v1/user')return ok(user);
    if(path==='/auth/v1/logout')return ok({});
    if(path==='/functions/v1/google-calendar')return ok({connected:false,enabled:false,selected:[],calendars:[],events:[],eventColors:{}});
    if(path==='/functions/v1/push-notifications')return ok({enabled:false,web_enabled:false,native_enabled:false,public_key:'qa'});
    if(path.startsWith('/functions/v1/'))return ok({});
    if(path.startsWith('/rest/v1/rpc/'))return ok(null);
    if(path==='/rest/v1/app_workspace_members')return ok([{workspace_id:workspace.id,user_id:user.id,role:'owner',email:user.email}]);
    if(path==='/rest/v1/app_workspaces')return ok([workspace]);
    if(path==='/rest/v1/app_profiles')return ok([{user_id:user.id,display_name:'Design QA'}]);
    if(path==='/rest/v1/app_tasks')return ok([]);
    if(path==='/rest/v1/app_spaces')return ok([]);
    if(path.startsWith('/rest/v1/'))return ok([]);
    return ok({});
  });
}

async function signIn(page){
  await enterLogin(page);
  await expect(page.locator('#googleLoginBtn')).toBeVisible({timeout:10000});
  await signInWithSession(page,user.email);
  await expect(page.locator('#appView')).toBeVisible({timeout:10000});
}

async function actionMetrics(page,view,selector){
  // MTG-프로젝트합치기 3단계: 사업영역 관리(projects)는 메뉴 버튼이 없어 사람이 가는 길(사업 보고 ⋯)로 연다.
  if(['projects','meetings'].includes(view))await clickView(page,view);else // NAV-조직사업합침: 사업 관리는 [조직·사업] 안 큰 탭
   await page.locator(`[data-view="${view}"]`).first().click();
  const el=page.locator(selector);
  await expect(el).toBeVisible({timeout:10000});
  return el.evaluate(node=>({
    height:node.getBoundingClientRect().height,
    radius:getComputedStyle(node).borderRadius,
    fontSize:getComputedStyle(node).fontSize
  }));
}

test('Design System 1.0 keeps 36px top-level actions and the 32px calendar toolbar',async({page})=>{
  test.setTimeout(60000);
  await page.setViewportSize({width:1024,height:900});
  await mockApp(page);
  await page.goto(`${appOrigin}/app/`);
  await signIn(page);

  const tokenNames=[
    '--kptu-bg','--kptu-surface','--kptu-ink','--kptu-muted','--kptu-border',
    '--kptu-primary','--kptu-success','--kptu-warning','--kptu-danger','--kptu-info',
    '--kptu-space-1','--kptu-space-2','--kptu-space-3','--kptu-space-4','--kptu-space-5','--kptu-space-6',
    '--kptu-radius-sm','--kptu-radius-md','--kptu-radius-lg',
    '--kptu-control-height','--kptu-action-compact-height'
  ];
  const values=await page.evaluate(names=>{
    const style=getComputedStyle(document.documentElement);
    return Object.fromEntries(names.map(name=>[name,style.getPropertyValue(name).trim()]));
  },tokenNames);
  for(const name of tokenNames)expect(values[name],name).not.toBe('');

  const calendarAction=await actionMetrics(page,'calendar','#newEventBtn');
  // UI-PC다듬기묶음: 이 시험은 PC 폭(1024) — [+ 일정 등록]은 같은 줄 [오늘]·보기 전환과 같은 작은 버튼 높이(--ds-compact-height 32px). (중간 폭 761~1023은 46px 그대로)
  expect(calendarAction.height).toBeCloseTo(32,0);

  const actions=[
    ['library','#newDocumentBtn']
  ];
  const metrics=[];
  for(const [view,selector] of actions)metrics.push(await actionMetrics(page,view,selector));
  // UI-PC프로젝트좌우(2026-10-20 사용자 확정): PC 프로젝트 화면의 [+ 프로젝트]는 왼쪽 목록 머리의 낮은 버튼
  // (일정 [+ 일정 등록]과 같은 --ds-compact-height 32px), 모서리는 다른 추가 버튼과 같다.
  const projectAction=await actionMetrics(page,'projects','#newProjectBtn');
  expect(projectAction.height).toBeCloseTo(32,0);expect(projectAction.height).toBeCloseTo(calendarAction.height,0);expect(projectAction.radius).toBe(metrics[0].radius);
  // UI-PC회의(2026-10-20): PC 회의 [+ 회의 결과]만 공용 입력칸 높이(--kptu-control-height 36px)로 줄였다. 다른 화면 버튼은 이번 범위 밖.
  const meetingAction=await actionMetrics(page,'meetings','#newMeetingBtn');
  // BIZ-버튼줄정리(10/29 시안 B): [+ 사업 보고]는 [+ 사업영역]과 같은 작고 낮은 32px(줄 끝 ⋯ 왼쪽).
  expect(meetingAction.height).toBeCloseTo(32,0);expect(meetingAction.height).toBeCloseTo(projectAction.height,0);expect(meetingAction.radius).toBe(metrics[0].radius);
  // UI-PC버튼36(2026-10-20) → LIB-위쪽한줄(11/09): 자료실 [+]는 위 줄 오른쪽 작은 아이콘(⑥, --ds-compact-height 32px)이다.
  expect(new Set(metrics.map(x=>Math.round(x.height))).size).toBe(1);
  for(const metric of metrics)expect(metric.height).toBeCloseTo(32,0);
  expect(new Set(metrics.map(x=>x.radius)).size).toBe(1);

  await clickView(page,'tasks');
  await expect(page.locator('#gtTaskSection')).toBeVisible();
  await page.waitForFunction(()=>window.KPTUGoogleTasks?.openEditor);await page.evaluate(()=>window.KPTUGoogleTasks.openEditor());
  const modal=page.locator('#gtTaskModal .modal-card');
  await expect(modal).toBeVisible();
  expect(await modal.evaluate(el=>getComputedStyle(el).borderRadius)).toBe('12px');
});

// MU3(요청 #3873): 사업 보고 줄 우클릭(PC)·⋯(폰) 메뉴에 [사업영역 바꾸기]. 누르면 쓰기·고치기 창 [사업영역] 칸과 같은 고르기 창('없음' 포함)
// → 고르면 바로 서버 저장(app_meetings PATCH — business_area_id·business_area_none·updated_at만) → 보던 보고의 '사업영역' 줄이 바로 바뀜.
// 실패하면 줄 그대로 + 다시 선택하라는 안내. Esc는 고르기 창만 닫고 저장하지 않음. 메뉴 구성은 열 때마다 같다(늦게 늘거나 줄지 않음).
// 모든 이름·글은 합성 값(filter-chip-fixture의 가짜 사업영역).
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {SHEET as AOP_SHEET,pressRow} from './helpers/area-org-picker.mjs';
import {openMeetingResult,selectMeetingRound} from './helpers/meeting-open.mjs';
import {pickFromTabMenu} from './helpers/tab-view.mjs';

test.use({timezoneId:'Asia/Seoul'});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';
const ITEMS=['수정','종류 바꾸기','사업영역 바꾸기','삭제'];

function state(){
  const s=baseState();s.meetingWrites=[];
  const row=(id,title,at,area)=>({id,workspace_id:s.workspace.id,title,series_name:title,round_no:1,meeting_at:at,transcript_text:'합성 결과 글',activity_kind:'meeting',business_area_id:area,business_area_none:false,next_plan:null,created_by:s.user.id,updated_at:at});
  s.meetings=[row('m-1','합성 정기 회의','2026-10-08T01:00:00Z',null),row('m-2','합성 대응 회의','2026-10-07T01:00:00Z','top-a')];
  return s;
}
async function open(page,s,width,{failPatch=false}={}){
  await page.clock.setFixedTime(new Date('2026-10-09T03:00:00Z')); // 보고가 든 주를 '이번 주'로
  await page.setViewportSize({width,height:900});await mockApp(page,s);
  if(failPatch)await page.route(`${SB}/rest/v1/app_meetings**`,route=>route.request().method()==='PATCH'?route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:'합성 실패'})}):route.fallback());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await signIn(page,testOrigin+'/app/?view=reports');await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  await expect(page.locator('#meetingsView')).toBeVisible();
  return errors;
}
// PC: 목록 줄을 우클릭(누른 자리에 메뉴). 폰: 줄을 눌러 연 보고 창의 ⋯.
async function openMenu(page,width,id){
  const menu=page.locator('#mrdMoreMenu');
  if(width>760){
    await selectMeetingRound(page,id);
    await page.locator(`#meetingList [data-meeting-round="${id}"]`).click({button:'right'});
  }else{
    if(!(await page.locator('#meetingRoundDetailModal').isVisible()))await openMeetingResult(page,id);
    await page.locator('#mrdMore').click();
  }
  await expect(menu).toBeVisible();
  return menu;
}
const areaLine=page=>page.locator('#mrdAreaView [data-biz-area-line]');

for(const width of [1280,412])test(`${width}: 사업 보고 메뉴 [사업영역 바꾸기] → 고르기 창 → 고르면 바로 저장·보던 보고 줄이 바뀜`,async({page})=>{
  const s=state(),errors=await open(page,s,width);
  let menu=await openMenu(page,width,'m-1');
  await expect(menu.locator('button')).toHaveText(ITEMS);
  // 다시 열어도 구성이 같다(열 때 한 번에 최종 모양).
  await page.keyboard.press('Escape');await expect(menu).toBeHidden();
  menu=await openMenu(page,width,'m-1');await expect(menu.locator('button')).toHaveText(ITEMS);
  await menu.locator('[data-mrd-more="area"]').click();
  const picker=page.locator(AOP_SHEET);await expect(picker).toBeVisible();await expect(menu).toBeHidden();
  await expect(picker.locator('h2')).toHaveText('사업영역 꼬리표');
  expect(await picker.locator('.aop-list [data-sheet-value]').evaluateAll(els=>els.slice(0,2).map(el=>[el.dataset.sheetValue,el.textContent]))).toEqual([['','선택하지 않음'],['__area_none__','없음']]);
  const before=s.meetingWrites.length;
  await pressRow(page,'p:child-a1');await expect(picker).toBeHidden();
  await expect.poll(()=>s.meetingWrites.length).toBe(before+1);
  const write=s.meetingWrites.at(-1);
  expect(Object.keys(write).sort()).toEqual(['business_area_id','business_area_none','updated_at']);
  expect(write).toMatchObject({business_area_id:'child-a1',business_area_none:false});
  await expect(areaLine(page)).toContainText('국토부 대응');
  // 다시 열면 고른 값이 고른 채로 보인다(서버 답으로 고친 보고).
  menu=await openMenu(page,width,'m-1');await menu.locator('[data-mrd-more="area"]').click();await expect(picker).toBeVisible();
  await expect(picker.locator('.aop-list [data-sheet-value="p:child-a1"]')).toHaveAttribute('aria-pressed','true');
  await page.keyboard.press('Escape');await expect(picker).toBeHidden();
  expect(s.meetingWrites.length).toBe(before+1);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
  expect(errors).toEqual([]);
});

test('412: [없음]을 고르면 business_area_none=true로 저장되고 보고에 "사업영역 없음"',async({page})=>{
  const s=state(),errors=await open(page,s,412);
  const menu=await openMenu(page,412,'m-2');await menu.locator('[data-mrd-more="area"]').click();
  const picker=page.locator(AOP_SHEET);await expect(picker).toBeVisible();
  await pressRow(page,'__area_none__');await expect(picker).toBeHidden();
  await expect.poll(()=>s.meetingWrites.length).toBe(1);
  expect(s.meetingWrites[0]).toMatchObject({business_area_id:null,business_area_none:true});
  await expect(areaLine(page)).toHaveText('사업영역 없음');
  expect(errors).toEqual([]);
});

test('1280: 고르기 창을 Esc로 닫으면 저장하지 않고 줄 그대로',async({page})=>{
  const s=state(),errors=await open(page,s,1280);
  const menu=await openMenu(page,1280,'m-2');await menu.locator('[data-mrd-more="area"]').click();
  const picker=page.locator(AOP_SHEET);await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');await expect(picker).toBeHidden();
  await expect(areaLine(page)).toContainText('공공기관 기능개혁 대응');
  expect(s.meetingWrites).toEqual([]);
  expect(errors).toEqual([]);
});

test('1280: 저장이 실패하면 줄 그대로 + 다시 선택하라는 안내',async({page})=>{
  const s=state(),errors=await open(page,s,1280,{failPatch:true});
  const menu=await openMenu(page,1280,'m-2');await menu.locator('[data-mrd-more="area"]').click();
  const picker=page.locator(AOP_SHEET);await expect(picker).toBeVisible();
  await pressRow(page,'p:child-a2');await expect(picker).toBeHidden();
  await expect(page.locator('#mrdStatus')).toContainText('다시 선택해 주세요');
  await expect(page.locator('#mrdStatus')).toHaveClass(/error/);
  await expect(areaLine(page)).toContainText('공공기관 기능개혁 대응');
  await expect(areaLine(page)).not.toContainText('산자부 대응');
  // 화면이 가진 보고도 그대로 — 다시 열면 원래 값이 골라져 있다.
  await openMenu(page,1280,'m-2');await page.locator('#mrdMoreMenu [data-mrd-more="area"]').click();await expect(picker).toBeVisible();
  await expect(picker.locator('.aop-list [data-sheet-value="p:top-a"]')).toHaveAttribute('aria-pressed','true');
  expect(errors).toEqual([]);
});

// 달력 보기(창 밖 줄): 보고 우클릭 = 같은 메뉴, [사업영역 바꾸기]도 창을 열지 않고 그 자리에서 고르고 저장(결과는 작은 알림).
test('1280 달력: 보고 우클릭 [사업영역 바꾸기] — 보고 창 없이 그 자리에서 저장',async({page})=>{
  const s=state(),errors=await open(page,s,1280);
  await pickFromTabMenu(page,'meetings','달력');
  const title=page.locator('#meetingList .rv-cal [data-mrd-meeting="m-1"]').first();await expect(title).toBeVisible();
  await title.click({button:'right'});
  const menu=page.locator('#mrdMoreMenu');await expect(menu).toBeVisible();await expect(menu.locator('button')).toHaveText(ITEMS);
  await menu.locator('[data-mrd-more="area"]').click();
  const picker=page.locator(AOP_SHEET);await expect(picker).toBeVisible();
  await pressRow(page,'p:top-a');await expect(picker).toBeHidden();
  await expect.poll(()=>s.meetingWrites.length).toBe(1);
  expect(s.meetingWrites[0]).toMatchObject({business_area_id:'top-a',business_area_none:false});
  await expect(page.locator('#meetingRoundDetailModal')).toBeHidden();
  await expect(page.getByText("사업영역을 '공공기관 기능개혁 대응'(으)로 바꿨어요.")).toBeVisible();
  expect(errors).toEqual([]);
});

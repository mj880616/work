import {test,expect} from '@playwright/test';
import {showReportsOf} from './helpers/meeting-open.mjs';
import {openBasketUpdate} from './helpers/forget-view.mjs';
import {openHome} from './helpers/home-entry.mjs';
import {clickView} from './helpers/shell-navigation.mjs';
// MTG-사업보고 2단계(화면만): '회의' 화면의 이름을 '사업 보고'로 바꾸고, 주소 ?view=reports(옛 ?view=meetings도 열림), PC 사이드바는 [프로젝트] 바로 아래.
// MTG-프로젝트합치기 3단계: [프로젝트] 메뉴가 없어져 PC 사이드바는 [노트] 바로 아래, 폰은 [메뉴] 창에서 하단바 4번째 칸으로 옮겼다.
// 바구니의 회의 연결은 FK 이름을 지정해 읽는다(연결 표에서 회의로 가는 길이 둘이 되어도 목록이 멈추지 않는다). 모든 이름은 합성 값.
const SB='https://xmlkxfjeagycwttklxjw.supabase.co';

// MULTI-하단바기본노트·S68-37: 새 계정(저장된 메뉴 순서 없음) PC 왼쪽 메뉴는 하단바 기본(홈·노트·일정·자료실·사진) 뒤 위 메뉴 — 조직 관리 바로 다음이 사업 관리.
test('PC 1280: new account sidebar shows 사업 보고 right under 조직 보고 (no 프로젝트 row); screen title, no lead line, URL',async({page})=>{
 await page.setViewportSize({width:1280,height:800});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await openHome(page,{menuLayout:null});
 const names=await page.locator('#appView>.app-nav :is(.nav-btn,.nav-sub-btn[data-view]):not(#mobileMenuOpen)').allTextContents();
 // NAV-조직사업합침: 조직 관리·사업 관리는 [조직·사업] 한 줄(메뉴 칸이 아님). NAV-조직사업하위줄: PC는 그 칸 아래 하위 줄(사업 관리·주간 보고, 첫 줄 조직 관리는 칸 머리와 같은 화면 data-goto).
 const i=names.indexOf('조직·사업');
 expect(i).toBeGreaterThanOrEqual(0);expect(names.slice(i+1,i+3)).toEqual(['사업 관리','주간 보고']);
 expect(await page.locator('#appView>.app-nav .nav-btn').allTextContents()).not.toContain('사업 관리');expect(names).not.toContain('조직 관리');expect(names).not.toContain('회의');expect(names).not.toContain('프로젝트');
 await clickView(page,'meetings');
 await expect(page.locator('#meetingsView')).toBeVisible();
 await expect(page).toHaveURL(/[?&]view=reports(?:&|$)/);
 await expect(page.locator('#meetingsView [data-report-lead]')).toHaveCount(0);
 await expect(page.locator('#meetingsView .add-list-head h2')).toHaveText('사업 관리');
 await expect(page.locator('[data-topline-where]')).toContainText('사업 관리');
 expect(errors).toEqual([]);
});

test('폰 390: 사업 보고 is the 4th bottom tab, not in the [메뉴] window; no sideways scroll',async({page})=>{
 await page.setViewportSize({width:390,height:800});
 await openHome(page);
 await expect(page.locator('.mobile-tabs > button').nth(3)).toHaveText('조직·사업'); // NAV-조직사업합침: 사업 관리는 [조직·사업] 안 큰 탭
 await page.locator('#mobileMenuTab:visible').click();
 const items=await page.locator('#mobileMenu nav button:visible').allTextContents();
 expect(items).not.toContain('잊지 말기');expect(items).not.toContain('사업 관리'); // NAV-잊지말기홈맨아래: 운영자 하단바의 잊지 말기 자리에는 [노트]가 선다
expect(items).not.toContain('조직·사업');expect(items).not.toContain('회의');
 await page.keyboard.press('Escape');await expect(page.locator('#mobileMenu')).toBeHidden();
 await page.locator('.mobile-tabs [data-view="team"]').click();
 await page.locator('#teamView [data-orgbiz-tabs] [data-view="meetings"]').click();
 await expect(page.locator('#meetingsView')).toBeVisible();
 await expect(page.locator('[data-mobile-view-name]')).toHaveText('조직·사업');
 await expect(page.locator('#meetingsView [data-orgbiz-tabs] [data-view="meetings"]')).toHaveText('사업'); // WEEKLY-머리한줄: 좁은 폭은 짧은 이름
 await expect(page.locator('#meetingsView [data-orgbiz-tabs] [data-view="meetings"]')).toHaveAccessibleName('사업 관리');
 await expect(page.locator('#meetingsView [data-report-lead]')).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

for(const [label,query] of [['new address','?view=reports'],['old address','?view=meetings']])for(const width of [390,1280])
 test(`${label} opens the screen at ${width}`,async({page})=>{
  await page.setViewportSize({width,height:800});
  await openHome(page,{query});
  await expect(page.locator('#meetingsView')).toBeVisible();
  await expect(page.locator('#meetingsView [data-report-lead]')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp('[?&]view='+(query.endsWith('reports')?'reports':'meetings')+'(?:&|$)'));
 });

test('PC: old and new addresses both survive back/forward between screens',async({page})=>{
 await page.setViewportSize({width:1280,height:800});
 await openHome(page,{query:'?view=meetings'});
 await expect(page.locator('#meetingsView')).toBeVisible();
 await clickView(page,'library');await expect(page.locator('#libraryView')).toBeVisible();
 await page.goBack();await expect(page.locator('#meetingsView')).toBeVisible();
 await page.goForward();await expect(page.locator('#libraryView')).toBeVisible();
 await clickView(page,'meetings');await expect(page).toHaveURL(/view=reports/);
 await page.goBack();await expect(page.locator('#libraryView')).toBeVisible();
 await page.goForward();await expect(page.locator('#meetingsView')).toBeVisible();
});

// 바구니: 회의 연결 읽기에 FK 이름이 있어야 한다. 이름 없는 임베드는 PostgREST가 모호하다고(PGRST201) 거절하는 상황을 흉내 낸다.
for(const width of [390,1280])test(`basket list opens with the meeting link chip named 사업 보고 at ${width}`,async({page})=>{
 await page.setViewportSize({width,height:900});
 const errors=[],selects=[];page.on('pageerror',e=>errors.push(e.message));
 const n='10000000-0000-4000-8000-000000000001',stamp='2026-10-12T01:00:00Z',meetingId='50000000-0000-4000-8000-000000000001';
 await openHome(page);
 await page.route(SB+'/rest/v1/app_notes?**',route=>route.fulfill({json:[{id:n,workspace_id:'w',occurred_at:stamp,updated_at:stamp,raw_text:'합성 메모 본문',ai_export_allowed:true,archived_at:null,attachments:[]}]}));
 await page.route(SB+'/rest/v1/app_record_links?**',route=>{
  const q=new URL(route.request().url()).searchParams;
  if(q.get('note_id')===undefined||!q.get('note_id')?.startsWith('in.'))return route.fulfill({json:[]});
  const select=q.get('select')||'';selects.push(select);
  if(/meeting:app_meetings\(/.test(select))return route.fulfill({status:300,json:{code:'PGRST201',message:'Could not embed because more than one relationship was found for app_record_links and app_meetings'}});
  return route.fulfill({json:[{id:'40000000-0000-4000-8000-000000000001',workspace_id:'w',note_id:n,status:'confirmed',summary:null,project_id:null,organization_id:null,meeting_id:meetingId,document_id:null,meeting:{title:'합성 정기 회의',series_name:'합성 정기 회의'}}]});
 });
 await page.evaluate(async()=>{await KPTUViewLoader.load('basket');KPTURouter.go('basket')});
 await expect(page.locator('#basketView')).toBeVisible();
 await openBasketUpdate(page,n); // S71-58 FORGET-처리전만: 연결된 업데이트는 처리 전 목록에 없다 — 상세 칩으로 본다
 const chip=page.locator('#basketView .basket-chip[data-chip-kind="meeting"]').first();
 await expect(chip).toContainText('합성 정기 회의');
 await expect(chip.locator('.a11y-only')).toHaveText('사업 보고: ');
 expect(selects.some(s=>s.includes('meeting:app_meetings!app_record_links_meeting_id_fkey(title,series_name)'))).toBe(true);
 expect(errors).toEqual([]);
});

// activity_kind(칸) 열이 없는 응답(지금 운영 DB)에서도 목록이 그대로 뜨고 '회의' 취급이다.
test('PC: meeting rows without activity_kind still list',async({page})=>{
 await page.setViewportSize({width:1280,height:800});
 await openHome(page);
 await page.route(SB+'/rest/v1/app_meetings?**',route=>route.fulfill({json:[{id:'60000000-0000-4000-8000-000000000001',workspace_id:'w',title:'합성 정기 회의',series_name:'합성 정기 회의',round_no:3,meeting_at:'2026-10-20T05:00:00Z',project_id:null,transcript_text:'합성 결과',created_at:'2026-10-20T05:00:00Z',updated_at:'2026-10-20T05:00:00Z'}]}));
 await clickView(page,'meetings');
 await showReportsOf(page); // BIZ-주간표이번주: 지난 주 보고는 [전체 기간]으로
 await expect(page.locator('#meetingsView')).toContainText('합성 정기 회의');
});

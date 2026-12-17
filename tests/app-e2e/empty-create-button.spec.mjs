// HELP-처음안내삭제(2026-12-11 사용자 요청 "이런 안내 흔적 다 없애기로 하지 않았나"): 조직·사업 관리 빈 화면에는
// 처음 시작 안내(무엇을 하는 곳 + 1~3 단계 + 예시) 없이 만드는 단추 하나만 있다. 단추는 작은 단추(secondary)이고 눌러 만들기는 그대로다.
// 요청 #4513(2026-12-16 사용자 '빈 칸에는 무엇을 하면 되는지 한 줄 안내'): 단추 앞에 '○○ 없음' 짧은 글 한 줄(공용 emptyActionHtml). 단계 안내는 여전히 없음.
// 서버는 가짜, 이름은 모두 합성 값.
import {test,expect} from '@playwright/test';
import {appOrigin,testOrigin} from './helpers/test-origin.mjs';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';

const orgBase=`${appOrigin}/tests/app-e2e/suborganization-filters-canonical-fixture.html`;
const SHOTS=process.env.HELP_FU_SHOTS;
const noGuide=async page=>{
  await expect(page.locator('[data-first-use], .fu-card, .fu-steps')).toHaveCount(0);
  await expect(page.locator('body')).not.toContainText('곳이에요');
};

for(const width of [412,1280])test(`${width}: 조직 빈 화면 = 안내 없이 [새 담당조직] 단추 하나 → 누르면 추가 창`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width,height:860});await page.goto(orgBase+'?orgs=none');
  const list=page.locator('#soOrganizationList');
  const empty=list.locator('[data-empty-create="team"]');await expect(empty).toBeVisible();
  await noGuide(page);
  const btns=empty.getByRole('button');await expect(btns).toHaveCount(1);
  await expect(btns.first()).toHaveText('새 담당조직');await expect(btns.first()).toHaveClass(/\bsecondary\b/);
  await expect(btns.first()).not.toHaveClass(/\bprimary\b/);
  // 작은 단추: 높이가 주 동작 높이보다 낮다(콤팩트)
  expect((await btns.first().boundingBox()).height).toBeLessThanOrEqual(36);
  // 목록 자리에는 설명 글 없이 '담당조직 없음' + 단추 한 줄(요청 #4513)
  expect((await empty.innerText()).replace(/\s+/g,' ').trim()).toBe('담당조직 없음 새 담당조직');
  const [t,b]=await Promise.all([empty.locator('.wait-empty-text').boundingBox(),btns.first().boundingBox()]);
  expect(Math.abs((t.y+t.height/2)-(b.y+b.height/2))).toBeLessThanOrEqual(4); // 한 줄
  if(SHOTS)await page.screenshot({path:`${SHOTS}/org-empty-${width}.png`});
  await btns.first().click();
  await expect(page.locator('#soEditModal')).toBeVisible();await expect(page.locator('#soEditHeading')).toHaveText('담당조직 추가');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

for(const width of [412,1280])test(`${width}: 사업 빈 화면 = 안내 없이 [+ 사업 만들기] 단추 하나 → 누르면 사업영역 관리 창`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width,height:900});
  const st=baseState();st.spaces=[];st.meetings=[];st.meetingWrites=[];
  await mockApp(page,st);
  await signIn(page,testOrigin+'/app/?view=reports');
  await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  const empty=page.locator('#meetingList [data-empty-create="meetings"]');await expect(empty).toBeVisible();
  await noGuide(page);
  const btns=empty.getByRole('button');await expect(btns).toHaveCount(1);
  await expect(btns.first()).toHaveText('+ 사업 만들기');await expect(btns.first()).toHaveClass(/\bsecondary\b/);
  expect((await empty.innerText()).replace(/\s+/g,' ').trim()).toBe('사업 없음 + 사업 만들기');
  // 같은 뜻의 주간 칸 한 줄은 그 동안 내지 않는다(단추 두 번 금지)
  await expect(page.locator('#bizWeekBox')).toBeHidden();
  if(SHOTS)await page.screenshot({path:`${SHOTS}/biz-empty-${width}.png`});
  await btns.first().click();
  await expect(page.locator('#areaWindow')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth)).toBeLessThanOrEqual(1);
  expect(errors).toEqual([]);
});

// 요청 #4513 완료 기준 '빈 조직과 불러오는 중인 조직을 구분할 수 있음': 다 읽기 전에는 '없음'·단추가 아니라 공용 기다림(움직이는 회색 빈 줄),
// 다 읽은 뒤 0곳이면 '담당조직 없음 [새 담당조직]', 못 읽었으면 공용 실패 한 줄 + [다시](누르면 다시 읽어 빈 상태로).
for(const width of [412,1280])test(`${width}: 조직 목록 불러오는 중 ≠ 빈 상태, 실패는 [다시]`,async({page})=>{
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setViewportSize({width,height:860});await page.goto(orgBase+'?orgs=none&orgshold');
  const list=page.locator('#soOrganizationList');
  const wait=list.locator('kptu-wait.wait');await expect(wait).toBeVisible();
  await expect(list.locator('[data-wait-empty]')).toHaveCount(0);
  await expect(list).not.toContainText('없음');
  // 회색 빈 줄이 움직인다(불러오는 중으로 읽힘)
  expect(await wait.locator('.wait-row').first().evaluate(el=>getComputedStyle(el).animationName)).toBe('wait-shine');
  await page.evaluate(()=>window.__releaseOrgs());
  await expect(list.locator('[data-empty-create="team"]')).toBeVisible();
  await expect(wait).toHaveCount(0);
  expect(errors).toEqual([]);
});
test('조직 목록을 못 읽으면 기다림이 남지 않고 실패 한 줄 + [다시] → 다시 읽어 빈 상태',async({page})=>{
  await page.setViewportSize({width:412,height:860});await page.goto(orgBase+'?orgs=none&orgsfail');
  const list=page.locator('#soOrganizationList');
  await expect(list.locator('[data-wait-fail]')).toBeVisible();
  await expect(list.locator('kptu-wait')).toHaveCount(0);
  await list.locator('[data-so-retry]').click();
  await expect(list.locator('[data-empty-create="team"]')).toBeVisible();
  await expect(list.locator('[data-wait-fail]')).toHaveCount(0);
});
test('움직임 줄이기 설정이면 회색 빈 줄이 멈춘다',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:412,height:860});await page.goto(orgBase+'?orgs=none&orgshold');
  const row=page.locator('#soOrganizationList kptu-wait .wait-row').first();await expect(row).toBeVisible();
  expect(await row.evaluate(el=>getComputedStyle(el).animationName)).toBe('none');
});

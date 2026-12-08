// WEEKLY-표폰열(사용자 결정 12/5, 시안 승인): 폰(폭 760px 이하)에서 주간 보고 '1) 요약' 표의 1·2·4열(사업영역·세부 과제·담당)은 아주 좁은 세로 글씨,
// 3열(진행 상황 및 이후 계획)이 남는 폭을 쓴다. PC·태블릿 폭은 그대로. 세로 글씨여도 칸이 잘리지 않고, 가로로 넘치지 않고, 눌러서 고치기가 된다.
// 서버는 가짜, 이름·글은 모두 합성 값. 시계 2026-11-09(월) 09:30(서울).
import {test,expect} from '@playwright/test';
import {baseState,mockApp,signIn} from './helpers/filter-chip-fixture.mjs';
import {testOrigin} from './helpers/test-origin.mjs';
import {installBusinessNowServer} from './helpers/business-now-server.mjs';

test.use({timezoneId:'Asia/Seoul'});
const SB='https://xmlkxfjeagycwttklxjw.supabase.co',NOW='2026-11-09T00:30:00Z';

async function open(page,width){
  await page.setViewportSize({width,height:900});
  await page.clock.setFixedTime(new Date(NOW));
  await mockApp(page,baseState());
  await page.route(`${SB}/rest/v1/app_weekly_exec_requests**`,route=>route.fulfill({status:200,contentType:'application/json',body:'[]'}));
  await installBusinessNowServer(page,{});
  await signIn(page,testOrigin+'/app/?view=reports');
  await page.waitForFunction(()=>window.KPTUViewLoader?.isLoaded('meetings'));
  const table=page.locator('#bizWeekBox .biz-sum-table');
  await expect(table).toBeVisible();
  await expect(page.locator('#bizWeekBox [data-bp-cell="progress"]').first()).toBeVisible(); // 표 모양 자리가 아니라 다 그린 표
  return table;
}
// 머리 4칸의 폭 비율과 글쓰기 방향, 몸통 세로 글씨 칸이 잘리거나 표가 가로로 넘치는지.
const measure=table=>table.evaluate(t=>{
  const w=el=>el.getBoundingClientRect().width,tw=w(t),heads=[...t.querySelectorAll('thead th')];
  return {
    ratio:heads.map(h=>w(h)/tw),
    modes:heads.map(h=>getComputedStyle(h).writingMode),
    bodyModes:[...new Set([...t.querySelectorAll('tbody .biz-cv')].map(c=>getComputedStyle(c).writingMode))],
    cut:[...t.querySelectorAll('.biz-cv')].filter(c=>c.scrollWidth>c.clientWidth+1||c.scrollHeight>c.clientHeight+1).length,
    wide:document.documentElement.scrollWidth-innerWidth,
    cvCount:t.querySelectorAll('tbody .biz-cv').length,
  };
});

for(const width of [390,412])test(`${width}: 폰은 1·2·4열이 좁은 세로 글씨, 3열이 넓다`,async({page})=>{
  const table=await open(page,width),m=await measure(table);
  expect(m.cvCount).toBeGreaterThan(0);
  expect(m.modes).toEqual(['vertical-rl','vertical-rl','horizontal-tb','vertical-rl']);
  expect(m.bodyModes).toEqual(['vertical-rl']);
  for(const i of [0,1,3])expect(m.ratio[i],`열 ${i+1} 폭 비율`).toBeLessThanOrEqual(0.13);
  expect(m.ratio[2],'3열 폭 비율').toBeGreaterThanOrEqual(0.66);
  expect(m.cut,'세로 글씨 칸이 잘림').toBe(0);
  expect(m.wide,'가로 넘침').toBeLessThanOrEqual(1);
});

for(const width of [884,1280])test(`${width}: 폰보다 넓으면 표 모양은 그대로(가로 글씨, 1열 18% 안팎)`,async({page})=>{
  const table=await open(page,width),m=await measure(table);
  expect(m.modes).toEqual(['horizontal-tb','horizontal-tb','horizontal-tb','horizontal-tb']);
  expect(m.bodyModes).toEqual(['horizontal-tb']);
  expect(m.ratio[0]).toBeGreaterThanOrEqual(0.15);
  expect(m.ratio[2]).toBeLessThanOrEqual(0.6);
});

test('390: 세로 글씨 칸 ⋯ 메뉴는 가로 모양이고, 담당·진행 칸을 눌러서 고칠 수 있다',async({page})=>{
  const table=await open(page,390);
  // ⋯ 단추(있을 때)와 그 메뉴 글자는 가로 그대로(세로로 눕지 않음).
  const more=table.locator('details.row-more').first();
  if(await more.count()){
    expect(await more.evaluate(el=>getComputedStyle(el).writingMode)).toBe('horizontal-tb');
    await more.locator('summary').click();
    const menu=more.locator('.row-more-menu');
    await expect(menu).toBeVisible();
    expect(await menu.evaluate(el=>getComputedStyle(el.querySelector('button')).writingMode)).toBe('horizontal-tb');
    await page.keyboard.press('Escape');
  }
  // 담당 칸을 고치는 동안은 글상자가 쓸 만한 폭이다(좁은 열을 잠시 풀고, 끝나면 다시 좁아짐).
  const owner=table.locator('[data-bp-cell="owner"]').first();
  await owner.click();
  const box=table.locator('td[data-bp-box="owner"] .cell-edit textarea,td[data-bp-box="owner"] .cell-edit input').first();
  await expect(box).toBeVisible();
  expect((await box.boundingBox()).width).toBeGreaterThanOrEqual(60);
  await page.keyboard.press('Escape');
  await expect(table.locator('.cell-edit')).toHaveCount(0);
  expect((await measure(table)).modes).toEqual(['vertical-rl','vertical-rl','horizontal-tb','vertical-rl']);
  // 진행 상황 칸은 좁히지 않은 넓은 열 그대로 고칠 수 있다.
  await table.locator('[data-bp-cell="progress"]').first().click();
  // V91-BR2: 진행 칸 글 칸 = 노트와 같은 편집기 작은 모양(app/cell-doc-edit.js).
  const pbox=table.locator('td[data-bp-box="progress"] .cell-edit [data-bp-doc]').first();
  await expect(pbox).toHaveAttribute('data-cell-doc-ready','1');
  await expect(pbox).toBeVisible();
  expect((await pbox.boundingBox()).width).toBeGreaterThanOrEqual(150);
});

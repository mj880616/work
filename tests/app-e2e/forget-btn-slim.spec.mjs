// S71-FORGET-단추줄이기(사용자 결정 2026-11-27 09:21): 잊지 말기 줄의 처리 단추를 줄인다.
// (1) AI 제안 줄의 [수정해서 할 일로]는 [할 일로]와 합쳤다 — [할 일로]를 누르면 텔레그램 줄처럼 고쳐 쓰는 할 일 창이 열린다.
// (2) AI 제안 줄의 [이미 할 일에 있음]은 없앴다(쳐내기는 [이미 함]).
// 하지 않는 것: ×([무시])와 [이미 함]은 합치지 않는다 — AI 할 일 찾기 학습이 둘을 따로 받는다(dismissed·done).
// FORGETWORK(2026-12-14 사용자 결정, 요청 4411): AI 제안·텔레그램 요청 줄은 잊지 말기 목록에서 없앴다 — 그 줄의 [할 일로] 창·[이미 함]·[무시] 기록(학습) 시험은 줄과 함께 없앴다.
// 남은 시험: 같은 줄 메뉴를 쓰는 가족 제안 줄에도 옛 단추([수정해서 할 일로]·[이미 할 일에 있음]·[내 일 아님])가 없고, [무시]는 줄에 있다.
// 서버는 흉내, 글·이름은 모두 지어낸 것. 화면 사진: S71_FORGET_SHOTS=<before|after>일 때만 docs/design/screens/s71-forget-btn/ 에 찍는다.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {fingerIfPhone} from './helpers/finger.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const famId = 'f0000000-0000-4000-8000-000000000001';

async function fixture(page, width) {
  await page.setViewportSize({width, height: 900});
  await fingerIfPhone(page, width); // 폰 폭 시험은 손가락 기기(helpers/finger.mjs)
  const famPatches = [];
  await openHome(page, {beforeLoad: async () => {
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_my_features', r => r.fulfill({json: ['telegram', 'family']}));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_family_notes', r => {
      const req = r.request();
      if (req.method() === 'PATCH') { famPatches.push(req.postDataJSON()); return r.fulfill({json: [{id: famId}]}); }
      return r.fulfill({json: [{id: famId, kind: 'plan', body: '가상 가족 약속 하나', said_when: null, firmness: 'planned', origin: 'telegram', origin_day: '2026-10-05', status: 'new', created_at: '2026-10-06T02:30:00Z'}]});
    });
    for (const t of ['app_todo_candidates', 'app_todo_feedback', 'app_feed_items', 'app_notes', 'app_record_links', 'app_journal_memorable']) await page.route(u => u.origin === SB && u.pathname === `/rest/v1/${t}`, r => r.fulfill({json: []}));
  }});
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await expect(page.locator('#basketView [data-forget-section]')).toBeVisible();
  await expect(line(page, `f:${famId}`)).toBeVisible();
  return {famPatches};
}
const line = (page, key) => page.locator(`#basketView [data-nbx-row="${key}"]`);
const sheet = page => page.locator('#forgetSendSheet'); // FORGET-보낼곳바깥단추(2026-12-18 사용자 결정): 가족 줄은 ⋯ 대신 [보낼 곳] 단추 → 이 창

for (const width of [1280, 412]) {
  test(`${width}px: 줄·[보낼 곳] 창에 [수정해서 할 일로]·[이미 할 일에 있음]·[내 일 아님]이 없고, [무시]·[이미 함]은 줄에`, async ({page}) => {
    await fixture(page, width);
    await expect(line(page, `f:${famId}`).locator('.nbx-more')).toHaveCount(0);
    for (const name of ['수정해서 할 일로', '이미 할 일에 있음', '내 일 아님']) await expect(line(page, `f:${famId}`).getByRole('button', {name, exact: true})).toHaveCount(0);
    await line(page, `f:${famId}`).getByRole('button', {name: '보낼 곳', exact: true}).click();
    await expect(sheet(page)).toBeVisible();
    for (const name of ['수정해서 할 일로', '이미 할 일에 있음', '내 일 아님', '무시']) await expect(sheet(page).getByRole('button', {name, exact: true})).toHaveCount(0);
    await expect(sheet(page).locator('[data-nbx-send]')).toHaveText(['가족 노트에', '일정으로', '할 일로', '다른 노트에']);
    await expect(line(page, `f:${famId}`).locator('[data-nbx-act="dismissed"]')).toHaveCount(1);
    await expect(line(page, `f:${famId}`).locator('[data-nbx-act="done"]')).toHaveCount(1);
    await expect(page.locator('#basketView [data-forget-link]')).toHaveCount(0);
  });
}

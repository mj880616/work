// S73-123 UI-칸접기(사용자 2026-12-01 "그리고 저 목록 사이드바 접었다 펼수있게 해줘" — 브리핑 룸 왼쪽 목록 칸):
// ① PC 1280: 맨 위 줄 단추 상자 맨 앞 작은 단추 [목록 칸 접기] → 왼쪽 목록이 접히고 오른쪽 브리핑이 두 칸 폭을 다 쓴다. 다시 누르면 끌어 놓은 폭 그대로 펼쳐진다.
//    접힘은 서버(view_prefs.split_shut)에 기억 — 다시 열어도 접힌 채, 열 때 한 번에(펼쳤다 접히는 깜박임 없음). 키보드 Enter·Space, aria-expanded.
// ② 공용 부품(split-resize.js)의 칸 접기라 경계 손잡이는 접은 동안 숨고, 펼치면 그대로 쓴다.
// ③ 폰 412(한 칸): 단추 없음. 오른쪽에 연 브리핑이 없으면(두 칸이 아님) 단추 없음.
// ④ DB 적용 전(서버가 split_shut을 모름): 이번 접속 동안은 접힌 채(다른 화면 기억은 그대로), 새로 열면 펼친 모양.
// 서버는 흉내(기기 저장 없음). 자료 이름은 모두 예시.
import { test, expect } from '@playwright/test';
import { openBriefRoom } from './helpers/brief-room-server.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';

const view = page => page.locator('#briefView');
const wrap = page => view(page).locator('.br-wrap');
const list = page => view(page).locator('[data-br-list]');
const detail = page => view(page).locator('[data-br-detail]');
const foldBtn = page => page.locator('.sf-tools[data-sf-tools="brief"] [data-split-fold="brief"]');
const boundary = page => view(page).locator('.split-resize-handle[role="separator"]');
const settle = page => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
const reopen = async page => {
  await page.reload();
  await page.waitForFunction(() => window.KPTURouter?.go);
  await page.evaluate(() => window.KPTURouter.go('brief'));
  await expect(view(page).locator('.br-row')).toHaveCount(3);
};
const width = async loc => (await loc.boundingBox())?.width ?? 0;

test('PC 1280: [목록 칸 접기] → 오른쪽이 두 칸 폭, 서버 기억·다시 열어도 접힌 채(깜박임 없음), 펼치면 끌어 놓은 폭 그대로', async ({ page }) => {
  test.setTimeout(90000);
  await page.setViewportSize({ width: 1280, height: 860 });
  const { prefs } = await openBriefRoom(page);
  await expect(detail(page)).toBeVisible();
  await expect(foldBtn(page)).toBeVisible();
  await expect(foldBtn(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(foldBtn(page)).toHaveAttribute('aria-label', '목록 칸 접기');
  await expect(foldBtn(page)).toHaveAttribute('aria-controls', 'brList');
  // 단추는 단추 상자 맨 앞(⋯ 앞), 높이는 같은 줄 작은 단추와 같다(--ds-compact-height).
  const firstTool = page.locator('.sf-tools[data-sf-tools="brief"] > :not([hidden])').first();
  await expect(firstTool).toHaveAttribute('data-split-fold', 'brief');
  const more = await page.locator('.sf-tools[data-sf-tools="brief"] [data-br-top-more]').boundingBox(), fb = await foldBtn(page).boundingBox();
  expect(Math.abs(fb.height - more.height)).toBeLessThan(1);

  // 경계를 끌어 목록 폭을 바꿔 둔다(펼칠 때 이 폭으로 돌아와야 한다).
  const h = await boundary(page).boundingBox(), y = h.y + 40, x = h.x + h.width / 2;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 40, y, { steps: 5 }); await page.mouse.move(x + 80, y, { steps: 5 }); await page.mouse.up();
  await settle(page);
  await expect.poll(() => prefs.value?.split_ratio?.brief ?? null).not.toBeNull();
  const ratio = prefs.value.split_ratio.brief, listW = await width(list(page)), detailW = await width(detail(page)), wrapW = await width(wrap(page));
  await page.screenshot({ path: 'docs/design/screens/s73-123/pc-1280-open.png', fullPage: false });

  // 접기: 목록이 안 보이고(누를 수도 없음) 오른쪽이 두 칸 폭, 경계 손잡이 숨음.
  await foldBtn(page).click(); await settle(page);
  await expect(foldBtn(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(foldBtn(page)).toHaveAttribute('aria-label', '목록 칸 펼치기');
  await expect(list(page)).toBeHidden();
  await expect(list(page)).toHaveAttribute('inert', '');
  expect(await width(detail(page))).toBeGreaterThan(detailW + listW - 4);
  expect(Math.abs((await width(detail(page))) - wrapW)).toBeLessThan(2);
  await expect(boundary(page)).toBeHidden();
  await expect.poll(() => prefs.value?.split_shut ?? null).toEqual(['brief']);
  expect(prefs.value.split_ratio.brief).toBe(ratio); // 끌어 놓은 폭은 그대로
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await expect(foldBtn(page)).toBeFocused();
  await page.screenshot({ path: 'docs/design/screens/s73-123/pc-1280-folded.png', fullPage: false });

  // 다시 열어도 접힌 채 — 열 때 한 번에(펼친 목록이 잠깐이라도 보이지 않는다).
  await page.addInitScript(() => {
    window.__shutLog = [];
    const watch = () => new MutationObserver(ms => { for (const m of ms) if (m.target.matches?.('.br-wrap')) window.__shutLog.push({ shut: m.target.hasAttribute('data-split-shut'), seen: !document.getElementById('briefView')?.classList.contains('hidden') }); })
      .observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-split-shut'] });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch, { once: true }); else watch();
    // 그려진 화면마다(프레임) 브리핑 룸이 보이는데 목록 칸이 보이는 순간이 있었나.
    window.__listFrames = 0;
    const tick = () => { const v = document.getElementById('briefView'), l = v?.querySelector('[data-br-list]');
      if (v && !v.classList.contains('hidden') && v.querySelector('.br-row') && l && getComputedStyle(l).visibility !== 'hidden' && l.getBoundingClientRect().width > 0) window.__listFrames++;
      requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  await reopen(page); await settle(page);
  await expect(list(page)).toBeHidden();
  await expect(foldBtn(page)).toHaveAttribute('aria-expanded', 'false');
  expect(Math.abs((await width(detail(page))) - wrapW)).toBeLessThan(2);
  const log = await page.evaluate(() => window.__shutLog);
  expect(log.filter(e => !e.shut)).toEqual([]); // 접힘이 풀렸다 다시 걸리는 일 없음
  expect(log.filter(e => e.shut).length).toBe(1);
  expect(await page.evaluate(() => window.__listFrames)).toBe(0); // 목록이 한 프레임도 보이지 않았다

  // 펼치기(키보드 Enter): 끌어 놓은 폭 그대로 돌아오고, 서버에서 칸이 지워진다.
  await foldBtn(page).focus(); await page.keyboard.press('Enter'); await settle(page);
  await expect(foldBtn(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(list(page)).toBeVisible();
  await expect(list(page)).not.toHaveAttribute('inert', '');
  expect(Math.abs((await width(list(page))) - listW)).toBeLessThan(3);
  await expect(boundary(page)).toBeVisible();
  await expect.poll(() => prefs.value?.split_shut ?? null).toBeNull();
  // Space로도 접힌다.
  await page.keyboard.press('Space'); await settle(page);
  await expect(foldBtn(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(list(page)).toBeHidden();
});

test('폰 412·연 브리핑 없는 두 칸: 접기 단추 없음', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 900 });
  await openBriefRoom(page);
  await expect(foldBtn(page)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'docs/design/screens/s73-123/phone-412-list.png', fullPage: false });
  // PC로 넓히면 단추가 생기고, 다시 폰 폭이면 사라진다(접은 채였어도 폰은 한 칸 목록).
  await page.setViewportSize({ width: 1280, height: 860 }); await settle(page);
  await expect(foldBtn(page)).toBeVisible();
  await foldBtn(page).click(); await settle(page);
  await expect(list(page)).toBeHidden();
  await page.setViewportSize({ width: 412, height: 900 }); await settle(page);
  await expect(foldBtn(page)).toBeHidden();
  // 폰은 한 칸(목록 → 보기): 접힘 표시가 남지 않는다(연 브리핑이 있으면 화면이 보기를 보이고, 뒤로 = 목록).
  await expect(wrap(page)).not.toHaveAttribute('data-split-shut', '');
  await expect(list(page)).not.toHaveAttribute('inert', '');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
});

test('PC 1280: 연 브리핑이 없으면(두 칸 아님) 단추 없음·목록 그대로', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await openBriefRoom(page, { status: 'failed' });
  await expect(detail(page)).toBeHidden();
  await expect(foldBtn(page)).toBeHidden();
  await expect(list(page)).toBeVisible();
});

test('DB 적용 전(서버가 split_shut을 모름): 이번 접속 동안은 접힌 채, 새로 열면 펼친 모양', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  await installViewPrefsServer(page, null, { denyKeys: ['split_shut'] });
  const { prefs } = await openBriefRoom(page);
  await page.evaluate(() => { window.__rejected = new Promise(r => addEventListener('kptu:view-prefs-rejected', e => r(e.detail), { once: true })); });
  await foldBtn(page).click(); await settle(page);
  await expect(list(page)).toBeHidden();
  // 서버가 거절해(서버 값으로 되돌림) 알림이 온 뒤에도 접힌 채.
  expect(JSON.stringify(await page.evaluate(() => window.__rejected))).toContain('split_shut');
  await settle(page);
  await expect(list(page)).toBeHidden();
  await expect(foldBtn(page)).toHaveAttribute('aria-expanded', 'false');
  expect(prefs.value?.split_shut ?? null).toBeNull();
  await reopen(page);
  await expect(list(page)).toBeVisible();
  await expect(foldBtn(page)).toHaveAttribute('aria-expanded', 'true');
});

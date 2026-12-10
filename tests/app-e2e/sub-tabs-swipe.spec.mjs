import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// V89-SW1 P1(결정 장부): 폰 하위 탭 줄은 좌우로 밀어 옆 탭으로 간다(공용 tab-swipe.js). 손짓은 실제 터치(CDP Input.dispatchTouchEvent)로 넣는다. 가짜 서버·합성 자료만 쓴다.
// RSW1(2026-12-10 사용자 결정, 요청 3976번 "읽기에서 좌우 스와이프로 탭 이동 아예 빼자"): [읽기](읽을 거리·추천·저장한 글·아스날)는 하위 탭·[글|밑줄|메모]·
// [저장한 글] 칩 모두 밀어도 그대로(눌러서만 옮김). 켜고 끄는 판정은 menu-model.mjs의 tabSwipe 한 곳. [파일] 하위 탭 밀기와 줄 밀기는 그대로.
test.use({ hasTouch: true });

const PANEL = { files: '#filesView', library: '#libraryView', outside: '#outsideView', recs: '#recsView', reading: '#readingView', arsenal: '#arsenalView' };
const view = page => page.evaluate(() => window.KPTURouter?.current);

async function swipe(page, view, dx, { at = null } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const p = at || await page.evaluate(sel => {
    const el = document.querySelector(`${sel} [data-menu-sub-tabs]`), r = el.getBoundingClientRect();
    // V93-FT1: 하단바 위 탭 줄([파일])이면 화면 가운데 높이에서 민다(줄 아래 200px은 화면 밖).
    return { x: Math.round(innerWidth / 2), y: getComputedStyle(el).position === 'fixed' ? Math.round(innerHeight / 2) : Math.round(r.bottom + 200) };
  }, PANEL[view]);
  const x0 = p.x - Math.sign(dx) * Math.abs(dx) / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: p.y }] });
  for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + dx * i / 6, y: p.y }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
async function open(page, query) {
  await page.setViewportSize({ width: 412, height: 860 });
  await openHome(page, { menuLayout: null, query });
  await expect.poll(() => view(page)).toBe(query.replace('?view=', ''));
}
async function expectStays(page, v) { await page.waitForTimeout(400); expect(await view(page)).toBe(v); }

const url = page => page.evaluate(() => location.pathname + location.search + location.hash);
const osTab = page => page.locator('#outsideView [data-os-tab][aria-selected="true"]').getAttribute('data-os-tab');
const rdChip = page => page.evaluate(() => document.querySelector('#readingView [data-filter-value][aria-checked="true"]')?.dataset.filterValue || '');

test('P1 [읽기] 하위 탭 폰 412(RSW1): 네 하위 탭 어디서 좌우로 밀어도 화면·주소 그대로, 누르면 옮김, 뒤로가기 = 이전 하위 화면', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, '?view=recs');
  await expect(page.locator('#recsView [data-menu-sub-tabs] button')).toHaveCount(4);
  for (const v of ['recs', 'reading', 'arsenal']) {
    if (v !== 'recs') { await page.locator(`${PANEL[await view(page)]} [data-menu-sub-tabs] [data-view="${v}"]`).click(); await expect.poll(() => view(page)).toBe(v); }
    const before = await url(page);
    for (const dx of [-140, 140]) { await swipe(page, v, dx); await expectStays(page, v); }
    expect(await url(page)).toBe(before);
  }
  await page.goBack();
  await expect.poll(() => view(page)).toBe('reading');
  await page.goForward();
  await expect.poll(() => view(page)).toBe('arsenal');
  expect(errors).toEqual([]);
});

test('P1 [읽기] 읽을 거리·저장한 글 폰 412(RSW1): [글|밑줄|메모] 보기와 [저장한 글] 칩도 좌우로 밀어도 그대로', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, '?view=outside');
  await expect(page.locator('#outsideView [data-os-tab]')).toHaveCount(3);
  const before = await url(page);
  for (const dx of [-140, -140, 140]) { await swipe(page, 'outside', dx); await expectStays(page, 'outside'); expect(await osTab(page)).toBe('text'); }
  expect(await url(page)).toBe(before);
  // 누르면 옮긴다(대조).
  await page.locator('#outsideView [data-os-tab="marks"]').click();
  await expect.poll(() => osTab(page)).toBe('marks');
  await page.locator('#outsideView [data-menu-sub-tabs] [data-view="reading"]').click();
  await expect.poll(() => view(page)).toBe('reading');
  await expect.poll(() => rdChip(page)).not.toBe('');
  const chip = await rdChip(page), at = await url(page);
  for (const dx of [-140, -140, 140]) { await swipe(page, 'reading', dx); await expectStays(page, 'reading'); expect(await rdChip(page)).toBe(chip); }
  expect(await url(page)).toBe(at);
  expect(errors).toEqual([]);
});

test('P1 하위 탭 밀기: 가로 스크롤 칸·입력 칸·글 쓰는 칸·끈 칸 안에서 시작한 밀기는 넘기지 않는다', async ({ page }) => {
  // RSW1: [읽기]는 밀기 자체가 없어 밀기가 남은 [파일] 하위 탭 줄에서 본다.
  await open(page, '?view=files');
  await page.evaluate(() => {
    const host = document.querySelector('#filesView');
    const box = (id, html, style = '') => { const d = document.createElement('div'); d.id = id; d.style.cssText = `position:fixed;left:0;width:412px;height:40px;z-index:99999;background:#eee;${style}`; d.innerHTML = html; host.appendChild(d); return d; };
    box('swScroll', '<div style="width:1200px;height:40px">가로로 긴 표</div>', 'top:560px;overflow-x:auto');
    box('swInput', '<textarea style="width:100%;height:36px"></textarea>', 'top:620px');
    box('swEdit', '<div contenteditable="true" style="height:36px">편집기</div>', 'top:680px');
    box('swOff', '<div style="height:36px">끈 칸</div>', 'top:740px').setAttribute('data-no-tab-swipe', '');
  });
  for (const y of [580, 640, 700, 760]) { await swipe(page, 'files', -140, { at: { x: 206, y } }); await expectStays(page, 'files'); }
  await swipe(page, 'files', -140, { at: { x: 206, y: 500 } }); // 그 밖에서는 넘어간다(대조)
  await expect.poll(() => view(page)).toBe('library');
});

test('P1 [파일] 하위 탭 폰 412: 회귀 없음 — 왼쪽으로 업무 자료, 맨 끝·맨 앞에서 그대로(V93-FT1: 자료 요약 없음), 뒤로가기', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, '?view=files');
  await swipe(page, 'files', -140);
  await expect.poll(() => view(page)).toBe('library');
  await swipe(page, 'library', -140); // V93-FT1: [자료 요약] 줄은 없앴다 — 맨 끝
  await expectStays(page, 'library');
  await page.goBack();
  await expect.poll(() => view(page)).toBe('files');
  await page.goForward();
  await expect.poll(() => view(page)).toBe('library');
  await swipe(page, 'library', 140);
  await expect.poll(() => view(page)).toBe('files');
  await swipe(page, 'files', 140); // 맨 앞
  await expectStays(page, 'files');
  expect(errors).toEqual([]);
});

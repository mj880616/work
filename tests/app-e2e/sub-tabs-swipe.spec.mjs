import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';

// V89-SW1 P1(결정 장부): 폰 하위 탭 줄([읽기]의 읽을 거리·추천·저장한 글·아스날, [파일]의 파일·업무 자료 — V93-FT1부터 하단바 위)은 좌우로 밀어 옆 탭으로 간다.
// 하위 탭이 둘 이상인 묶음은 모두 같은 규칙(menu-sub-tabs.js GROUPS). 손짓은 실제 터치(CDP Input.dispatchTouchEvent)로 넣는다. 가짜 서버·합성 자료만 쓴다.
// 화면 자기 보기 줄 밀기([읽을 거리] 탭·[저장한 글] 칩)는 옮길 수 있을 때 먼저 가지고, 끝에서만 옆 하위 탭으로 넘어간다.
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

test('P1 [읽기] 하위 탭 폰 412: 좌우 밀기로 옆 탭, 끝에서는 그대로, 뒤로가기 = 이전 하위 화면', async ({ page }) => {
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await open(page, '?view=recs');
  await expect(page.locator('#recsView [data-menu-sub-tabs] button')).toHaveCount(4);
  await swipe(page, 'recs', -140); // 추천 → 저장한 글
  await expect.poll(() => view(page)).toBe('reading');
  await swipe(page, 'reading', 140); // 저장한 글(첫 칩) → 앞 하위 탭
  await expect.poll(() => view(page)).toBe('recs');
  await swipe(page, 'recs', -140);
  await expect.poll(() => view(page)).toBe('reading');
  // 저장한 글은 칩 [전체|안 읽음|밑줄|메모]를 먼저 넘긴다(칩 끝에서만 옆 하위 탭).
  for (let i = 0; i < 3; i++) { await swipe(page, 'reading', -140); await expectStays(page, 'reading'); }
  await swipe(page, 'reading', -140);
  await expect.poll(() => view(page)).toBe('arsenal');
  await swipe(page, 'arsenal', -140); // 맨 끝
  await expectStays(page, 'arsenal');
  await page.goBack();
  await expect.poll(() => view(page)).toBe('reading');
  await page.goForward();
  await expect.poll(() => view(page)).toBe('arsenal');
  expect(errors).toEqual([]);
});

test('P1 [읽기] 읽을 거리: 화면 자기 탭을 먼저 넘기고 끝에서 옆 하위 탭(추천)으로, 첫 탭에서 오른쪽 밀기는 그대로', async ({ page }) => {
  await open(page, '?view=outside');
  await swipe(page, 'outside', 140);
  await expectStays(page, 'outside'); // 맨 앞 하위 탭
  await swipe(page, 'outside', -140);
  await expectStays(page, 'outside'); // 화면 자기 탭이 먼저 옮겨진다
  let left = 0;
  while ((await view(page)) === 'outside' && left++ < 8) { await swipe(page, 'outside', -140); await page.waitForTimeout(250); }
  expect(await view(page)).toBe('recs');
  expect(left).toBeGreaterThanOrEqual(1);
});

test('P1 하위 탭 밀기: 가로 스크롤 칸·입력 칸·글 쓰는 칸·끈 칸 안에서 시작한 밀기는 넘기지 않는다', async ({ page }) => {
  await open(page, '?view=recs');
  await page.evaluate(() => {
    const host = document.querySelector('#recsView');
    const box = (id, html, style = '') => { const d = document.createElement('div'); d.id = id; d.style.cssText = `position:fixed;left:0;width:412px;height:40px;z-index:99999;background:#eee;${style}`; d.innerHTML = html; host.appendChild(d); return d; };
    box('swScroll', '<div style="width:1200px;height:40px">가로로 긴 표</div>', 'top:560px;overflow-x:auto');
    box('swInput', '<textarea style="width:100%;height:36px"></textarea>', 'top:620px');
    box('swEdit', '<div contenteditable="true" style="height:36px">편집기</div>', 'top:680px');
    box('swOff', '<div style="height:36px">끈 칸</div>', 'top:740px').setAttribute('data-no-tab-swipe', '');
  });
  for (const y of [580, 640, 700, 760]) { await swipe(page, 'recs', -140, { at: { x: 206, y } }); await expectStays(page, 'recs'); }
  await swipe(page, 'recs', -140); // 그 밖에서는 넘어간다(대조)
  await expect.poll(() => view(page)).toBe('reading');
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
  await page.evaluate(() => { // 임시 진단(FT2) — 지우기 전 merge 금지
    const log = window.__ft2 = [], t = () => Math.round(performance.now());
    const pos = e => { const p = e.touches?.[0] || e.changedTouches?.[0]; return p ? `${Math.round(p.clientX)},${Math.round(p.clientY)}` : '-'; };
    for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) document.addEventListener(k, e => log.push(`${t()} ${k} ${pos(e)} tgt=${e.target?.id || e.target?.className || e.target?.tagName} cur=${window.KPTURouter?.current} sy=${scrollY} sel=${JSON.stringify(String(getSelection?.() || ''))} hid=${document.getElementById('libraryView')?.classList.contains('hidden')}`), { capture: true, passive: true });
    window.addEventListener('kptu:view-changed', e => log.push(`${t()} view-changed ${e.detail?.view} ${e.detail?.source}`));
    window.addEventListener('kptu:before-view-change', e => queueMicrotask(() => log.push(`${t()} before ${e.detail?.view} prevented=${e.defaultPrevented}`)));
    window.addEventListener('popstate', () => log.push(`${t()} popstate ${location.search}`));
    window.addEventListener('scroll', () => log.push(`${t()} scroll ${scrollY}`), { capture: true, passive: true });
    for (const k of ['pushState', 'replaceState', 'go', 'back', 'forward']) { const f = history[k].bind(history); history[k] = (...a) => { log.push(`${t()} history.${k} ${JSON.stringify(a.slice(0, 1)).slice(0, 60)} ${String(a[2] || '').slice(0, 60)}`); return f(...a); }; }
    log.push(`${t()} start bound=${document.getElementById('libraryView')?.dataset.tabSwipe} files=${document.getElementById('filesView')?.dataset.tabSwipe} entry=${window.navigation?.currentEntry?.index}/${window.navigation?.entries?.().length}`);
    let n = 0; const tick = () => { log.push(`${t()} tick cur=${window.KPTURouter?.current} url=${location.search}`); if (++n < 20) setTimeout(tick, 100); }; setTimeout(tick, 100);
    const go = window.KPTURouter.go; window.KPTURouter.go = (v, o) => { const r = go(v, o); log.push(`${t()} router.go ${v} ${o?.source} -> ${r}`); return r; };
  });
  await swipe(page, 'library', 140);
  try { await expect.poll(() => view(page)).toBe('files'); }
  catch (err) { console.log('FT2-DIAG\n' + (await page.evaluate(() => window.__ft2.join('\n')))); throw err; }
  await swipe(page, 'files', 140); // 맨 앞
  await expectStays(page, 'files');
  expect(errors).toEqual([]);
});

test('임시 진단(FT2): 이 시험이 있는 동안 merge 금지', () => { expect('진단 커밋').toBe('지움'); });

import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { start, openFiles, filesViewButton } from './helpers/files-server.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { bootLibrary, libFolder, libDoc } from './helpers/library-folder-server.mjs';
import { pickLibraryCategories } from './helpers/library-categories.mjs';
// FILES-머리한줄(2026-11-29 사용자 결정 "한줄화 제안" → CC 시안 → "ㄱ", docs/design/approved/files-head-one-line.md)
// → V93-FT1(2026-12-09 사용자 결정 "파일이랑 업무자료 상단 버튼 메뉴 남은 건 그 윗줄 제목줄로 합쳐"): 폰 탭 [파일|업무 자료]는 하단바 위(files-tabs-bottom.spec.mjs),
//   화면 머리 줄에 남던 단추는 앱 머리 줄 제목 오른쪽 한 줄로 —
// - [파일] 탭: 제목 '파일' · 저장소 그림 단추(원드라이브·구글 드라이브·이 폰) · 보기 단추 하나(지금 보기 그림, 누르면 다른 보기) · 찾기. 344까지 한 줄.
// - [업무 자료] 탭: 제목 · [폴더 ▾][분류 ▾] · 찾기·＋·⋯. 분류 단추 글자는 실제 걸린 상태('전체' 또는 고른 이름, 앞말 '분류:' 없음), 읽기 이름은 '분류: …'.
//   앱 머리 줄에 안 들어가는 좁은 폭(344)에서는 화면 첫 줄에 한 줄로 남는다. 어느 쪽이든 가로 넘침·글자 잘림 없음. 열 때 줄 모양이 바뀌지 않는다.
// 가짜 서버·합성 자료만 쓴다.
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.5.0';
const SHOTS = process.env.FILES_HEAD_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
const HEAD = '#appView > .mobile-shell-header';

// 폰 앱 다리 흉내(허락 전: [이 폰] 단추는 보이되 흐림). files-search-row.spec.mjs와 같은 모양.
async function phoneApp(page) {
  await page.addInitScript(() => {
    const listeners = [];
    window.KPTUAppShell = {
      postMessage(m) { if (m === 'pfiles:hello') setTimeout(() => listeners.forEach(fn => fn({ data: `pfiles:state:${JSON.stringify({ v: 1, can: true, all: false })}` })), 0); },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    };
  });
}

// 머리 줄 한 번에 재기(V93-FT1): 단추([data-sub-tabs-line] 안의 보이는 단추)가 있는 줄(앱 머리 줄 또는 화면 첫 줄)에서 모두 같은 줄인가, 넘침·잘림.
// where = 'head'(앱 머리 줄 제목 오른쪽) | 'row'(화면 첫 줄). 같은 줄 기준은 앱 머리 줄이면 제목, 화면 첫 줄이면 첫 단추.
const headLine = (page, panel) => page.evaluate(({ panel, head }) => {
  const r = el => el.getBoundingClientRect();
  const h = document.querySelector(head), name = h.querySelector(':scope > [data-mobile-view-name]');
  const lines = [...h.querySelectorAll('[data-screen-seg="head"] > [data-sub-tabs-line]'), ...document.querySelectorAll(`${panel} [data-sub-tabs-slot] > [data-sub-tabs-line]`)];
  const parts = lines.filter(el => el.getClientRects().length)
    .flatMap(el => el.matches('button,select') ? [el] : [...el.querySelectorAll('button')].filter(b => b.getClientRects().length));
  if (!parts.length) return null;
  const where = h.contains(parts[0]) ? 'head' : 'row', box = where === 'head' ? h : parts[0].closest('[data-sub-tabs-slot]');
  const ref = where === 'head' ? name : parts[0], mid = el => r(el).top + r(el).height / 2;
  const clipped = [...parts, ...(where === 'head' ? [name] : [])].filter(el => {
    const text = el.querySelector('.lu-cat-pick-text') || el;
    return el.tagName !== 'SELECT' && el.textContent.trim() && text.scrollWidth > text.clientWidth + 1; // 그림 단추(글자 없음)는 빼고
  }).map(el => el.textContent.trim());
  return {
    where, parts: parts.length, partTops: parts.map(p => Math.round(mid(p) - mid(ref))),
    rightInside: parts.every(p => r(p).right <= r(box).right + 0.5), afterName: where !== 'head' || parts.every(p => r(p).left >= r(name).right - 0.5),
    clipped, overflow: document.documentElement.scrollWidth - innerWidth, tabsInRow: document.querySelectorAll(`${panel} [data-sub-tabs-slot] [data-menu-sub-tabs]`).length,
  };
}, { panel, head: HEAD });
// 화면이 처음 보일 때부터 매 그림마다 머리 줄 모양(앱 머리 줄 단추 자리·폭)을 적는다 — 열 때 줄 수·폭이 바뀌지 않는지.
// 재는 때는 그 그림을 그린 바로 뒤(requestAnimationFrame 안에서 보낸 메시지 = 그리기 다음 일). rAF 안에서 바로 재면 그리기 전 크기 알림
// (ResizeObserver — 화면에 나오기 전 마지막 맞춤)보다 앞이라 화면에 나오지 않은 중간 모양을 잴 수 있다.
async function recordOpen(page, panel) {
  await page.evaluate(({ panel, head }) => {
    window.__headFrames = [];
    const ch = new MessageChannel();
    const tick = () => ch.port2.postMessage(0);
    ch.port1.onmessage = () => {
      const p = document.querySelector(panel);
      if (p && !p.classList.contains('hidden') && p.getClientRects().length) {
        const seg = document.querySelector(`${head} [data-screen-seg="head"]`), rr = el => [el.getBoundingClientRect().x, el.getBoundingClientRect().width].map(Math.round).join(',');
        window.__headFrames.push(JSON.stringify({ seg: [...seg.children].filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden').map(rr) }));
      }
      if (window.__headFrames.length < 40) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, { panel, head: HEAD });
}
const frames = page => page.evaluate(() => [...new Set(window.__headFrames)]);

for (const width of [412, 344]) test.describe(`폰 앱 ${width}`, () => {
  test.use({ viewport: { width, height: 860 }, userAgent: ANDROID, hasTouch: true, isMobile: true });
  test(`[파일] 탭 머리 한 줄 = 탭 · 저장소 그림 셋 · 보기 단추 하나${width === 344 ? ' · 짧은 이름' : ''}`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors } = await start(page, width);
    await phoneApp(page);
    await installViewPrefsServer(page);
    await page.reload();
    await recordOpen(page, '#filesView');
    await openFiles(page, width);
    const root = page.locator('#filesRoot'), head = page.locator(HEAD);
    await expect(head.locator('[data-fx-src="ph"]')).toBeVisible();
    const m = await headLine(page, '#filesView');
    expect(m.where, '앱 머리 줄 제목 오른쪽').toBe('head');
    expect(m.tabsInRow, '화면 머리 줄에 탭 없음(하단바 위)').toBe(0);
    expect(m.parts).toBe(4); // 원드라이브·구글 드라이브·이 폰·보기
    for (const d of m.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2); // 제목과 같은 줄(세로 가운데가 같음)
    expect(m.afterName).toBe(true);
    expect(m.rightInside).toBe(true);
    expect(m.clipped).toEqual([]);
    expect(m.overflow).toBeLessThanOrEqual(0);
    // 옛 둘째 줄(출처 칩 줄·붙은 [한 칸 | 두 칸])은 없다 — 보기 단추는 하나, 지금 보기 그림 하나만.
    await expect(page.locator('[data-fx-view]')).toHaveCount(1);
    await expect(page.locator('[data-fx-view-seg],[data-fx-one]')).toHaveCount(0);
    // 열 때 한 번에 최종 모양: 처음 보인 그림부터 앱 머리 줄 단추 자리·폭이 한 가지.
    expect(await frames(page)).toHaveLength(1);
    await shot(page, `files-${width}`);
    // 저장소 그림 단추: 누르면 꺼짐/켜짐(지금 칩과 같은 동작) — 구글 드라이브를 끄면 나무에서 그 상자가 빠지고 다시 켜면 돌아온다.
    const gd = head.locator('[data-fx-src="gd"]');
    await expect(gd).toHaveAttribute('aria-pressed', 'true');
    await gd.click();
    await expect(gd).toHaveAttribute('aria-pressed', 'false');
    await expect(root.locator('[data-fx-tree] [data-fx-box="gd"]')).toHaveCount(0);
    await gd.click();
    await expect(gd).toHaveAttribute('aria-pressed', 'true');
    await expect(root.locator('[data-fx-tree] [data-fx-box="gd"]')).toHaveCount(1);
    // [이 폰]은 허락 전이라 흐림 — 누르면 허락 안내(지금 칩과 같은 동작).
    await expect(head.locator('[data-fx-src="ph"]')).toHaveClass(/fx-src-off/);
    // 보기 단추 하나: 누르면 두 칸(그림·이름이 두 칸), 다시 누르면 한 칸. 줄은 그대로 한 줄.
    const view = filesViewButton(page);
    await expect(view).toHaveAttribute('aria-label', '보기: 한 칸');
    await view.click();
    await expect(root.locator('[data-fx-pane-i="1"]')).toHaveCount(1);
    await expect(view).toHaveAttribute('aria-label', '보기: 두 칸');
    await expect(view.locator('.fx-two-ic')).toBeVisible();
    await expect(view.locator('.fx-one-ic')).toBeHidden();
    const m2 = await headLine(page, '#filesView');
    for (const d of m2.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2);
    expect(m2.where).toBe('head');
    await view.click();
    await expect(root.locator('[data-fx-pane-i="1"]')).toHaveCount(0);
    await expect(view).toHaveAttribute('aria-label', '보기: 한 칸');
    expect(errors).toEqual([]);
  });
});

const FOLDERS = [libFolder('fa', 'top-a', { name: '가상 A' })];
const DOCS = [libDoc('a-1', 'top-a', { category: '정책', title: '가상 요구안' }), libDoc('m-1', null, { category: '회의' }), libDoc('n-1', null, { category: '교육', title: '가상 교육 자료' })];
for (const width of [460, 412, 344]) test(`폰 ${width}: [업무 자료] [폴더 ▾][분류 ▾] 한 줄(460 앱 머리 줄 · 412 글꼴 따라 · 344 화면 첫 줄) · 분류 단추 글자는 실제 걸린 상태`, async ({ page }) => {
  test.setTimeout(90000);
  const { errors } = await bootLibrary(page, width, { folders: FOLDERS, items: [], docs: DOCS });
  const pick = page.locator('#libraryCategoryPick');
  await expect(pick).toHaveAttribute('data-label', /^분류: /);
  // 처음 상태는 회의만 꺼 둔 기본 — 글자는 앞말 없이 실제 걸린 값, 읽기 이름은 '분류: …'.
  await expect(pick).toHaveText('회의 빼고');
  await expect(pick).toHaveAccessibleName('분류: 회의 빼고');
  // 가장 긴 처음 글자에서도 한 줄. 앱 머리 줄에 들어가면 그리로(좁은 단계 포함), 아니면 화면 첫 줄 — 412는 글꼴 폭에 따라 둘 중 하나(어느 쪽이든 아래 검사: 같은 줄·잘림 없음·넘침 없음),
  // 460은 넉넉해 늘 앱 머리 줄, 344는 늘 화면 첫 줄.
  const m0 = await headLine(page, '#libraryView');
  if (width !== 412) expect(m0.where).toBe(width === 344 ? 'row' : 'head');
  for (const d of m0.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2);
  expect(m0.clipped).toEqual([]);
  await pickLibraryCategories(page, []);
  await expect(pick).toHaveText('전체');
  await expect(pick).toHaveAccessibleName('분류: 전체');
  const m = await headLine(page, '#libraryView');
  expect(m.tabsInRow, '화면 첫 줄에 탭 없음(하단바 위)').toBe(0);
  expect(m.parts).toBe(2); // [폴더 ▾][분류 ▾]
  for (const d of m.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2);
  expect(m.afterName).toBe(true);
  expect(m.rightInside).toBe(true);
  expect(m.clipped).toEqual([]);
  expect(m.overflow).toBeLessThanOrEqual(0);
  await shot(page, `library-${width}`);
  await pickLibraryCategories(page, ['정책']);
  await expect(pick).toHaveText('정책');
  await expect(pick).toHaveAccessibleName('분류: 정책');
  const m2 = await headLine(page, '#libraryView');
  for (const d of m2.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2);
  expect(m2.clipped).toEqual([]);
  expect(errors).toEqual([]);
});

test('PC 1280: [파일] 맨 위 줄 한 줄 · 저장소 그림 단추 · 보기 단추 하나(탭은 왼쪽 메뉴 하위 줄)', async ({ page }) => {
  test.setTimeout(90000);
  const { errors } = await start(page, 1280);
  await openFiles(page, 1280);
  const top = page.locator('#filesRoot .fx-top');
  await expect(top.locator('[data-menu-sub-tabs]')).toHaveCount(0);
  await expect(page.locator('#appView > .app-nav [data-nav-sub="files"] .nav-sub-btn')).toHaveText(['업무 자료', '드라이브', '사진']); // V93-FT1: 자료 요약 없음 · 보강: 하위 [드라이브|업무 자료]
  const m = await top.evaluate(el => {
    const r = x => x.getBoundingClientRect();
    const items = [...el.querySelectorAll('[data-src-chip],[data-fx-view],[data-fx-sort]')].filter(x => x.getClientRects().length && !x.hidden);
    const mid = x => r(x).top + r(x).height / 2, m0 = mid(items[0]);
    return { same: items.every(x => Math.abs(mid(x) - m0) <= 3), n: items.length, views: el.querySelectorAll('[data-fx-view]').length, overflow: document.documentElement.scrollWidth - innerWidth };
  });
  expect(m.same).toBe(true);
  expect(m.views).toBe(1);
  expect(m.overflow).toBeLessThanOrEqual(0);
  await shot(page, 'files-1280');
  await filesViewButton(page).click();
  await expect(page.locator('#filesRoot [data-fx-pane-i="1"]')).toHaveCount(1);
  await expect(filesViewButton(page)).toHaveAttribute('aria-label', '보기: 두 칸');
  expect(errors).toEqual([]);
});

import { test, expect } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { start, openFiles, filesViewButton } from './helpers/files-server.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { bootLibrary, libFolder, libDoc } from './helpers/library-folder-server.mjs';
import { pickLibraryCategories } from './helpers/library-categories.mjs';
// FILES-머리한줄(2026-11-29 사용자 결정 "한줄화 제안" → CC 시안 → "ㄱ", docs/design/approved/files-head-one-line.md):
// - [파일] 탭: 한 줄 = 왼쪽 탭 [파일][업무 자료][브리핑 룸] · 오른쪽 저장소 그림 단추(원드라이브·구글 드라이브·이 폰) + 보기 단추 하나(지금 보기 그림, 누르면 다른 보기).
// - [업무 자료] 탭: 한 줄 = 왼쪽 탭 · 오른쪽 [폴더 ▾][분류 ▾]. 분류 단추 글자는 실제 걸린 상태('전체' 또는 고른 이름, 앞말 '분류:' 없음), 읽기 이름은 '분류: …'.
// - 좁은 폭(폴드 접힘 344)에서 안 들어가면 탭 글자만 짧은 이름 '업무'·'브리핑'(읽기 이름은 긴 이름). 가로 넘침·글자 잘림 없음. 열 때 줄 수·폭이 바뀌지 않는다.
// 가짜 서버·합성 자료만 쓴다.
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/0.5.0';
const SHOTS = process.env.FILES_HEAD_SHOTS || '';
const shot = async (page, name) => { if (SHOTS) { mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
const TABS = ['파일', '업무 자료', '브리핑 룸'];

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

// 머리 줄 한 번에 재기: 탭 줄과 같은 줄에 서야 하는 단추([data-sub-tabs-line] 안의 보이는 단추)가 모두 탭과 같은 줄인가, 넘침·잘림.
const headLine = (page, panel) => page.evaluate(panel => {
  const r = el => el.getBoundingClientRect();
  const slot = document.querySelector(`${panel} [data-sub-tabs-slot]`), strip = slot?.querySelector('[data-menu-sub-tabs]');
  if (!slot || !strip) return null;
  const tabs = [...strip.querySelectorAll('button')], t0 = r(tabs[0]);
  const parts = [...slot.querySelectorAll('[data-sub-tabs-line]')].filter(el => el.getClientRects().length)
    .flatMap(el => el.matches('button,select') ? [el] : [...el.querySelectorAll('button')].filter(b => b.getClientRects().length));
  const clipped = [...tabs, ...parts].filter(el => {
    const text = el.querySelector('.lu-cat-pick-text') || el;
    return el.tagName !== 'SELECT' && el.textContent.trim() && text.scrollWidth > text.clientWidth + 1; // 그림 단추(글자 없음)는 빼고
  }).map(el => el.textContent.trim());
  return {
    texts: tabs.map(b => b.textContent.trim()), names: tabs.map(b => b.getAttribute('aria-label') || b.textContent.trim()),
    tabTop: Math.round(t0.top), partTops: parts.map(p => Math.round(r(p).top + r(p).height / 2 - (t0.top + t0.height / 2))),
    rightInside: parts.every(p => r(p).right <= r(slot).right + 0.5), tabsLeft: parts.every(p => r(p).left >= r(tabs[tabs.length - 1]).right),
    parts: parts.length, clipped, overflow: document.documentElement.scrollWidth - innerWidth,
    stripW: Math.round(r(strip).width), slotW: Math.round(r(slot).width),
  };
}, panel);

// 화면이 처음 보일 때부터 매 그림마다 머리 줄 모양(탭 글자·줄 높이·단추 수)을 적는다 — 열 때 줄 수·폭이 바뀌지 않는지.
// 재는 때는 그 그림을 그린 바로 뒤(requestAnimationFrame 안에서 보낸 메시지 = 그리기 다음 일). rAF 안에서 바로 재면 그리기 전 크기 알림
// (ResizeObserver — 화면에 나오기 전 마지막 맞춤)보다 앞이라 화면에 나오지 않은 중간 모양을 잴 수 있다.
async function recordOpen(page, panel) {
  await page.evaluate(panel => {
    window.__headFrames = [];
    const ch = new MessageChannel();
    const tick = () => ch.port2.postMessage(0);
    ch.port1.onmessage = () => {
      const p = document.querySelector(panel), slot = p?.querySelector('[data-sub-tabs-slot]');
      if (p && !p.classList.contains('hidden') && p.getClientRects().length && slot?.getClientRects().length) {
        const strip = slot.querySelector('[data-menu-sub-tabs]');
        window.__headFrames.push(JSON.stringify({ h: Math.round(slot.getBoundingClientRect().height), tabs: strip ? strip.textContent : null, sw: strip ? Math.round(strip.getBoundingClientRect().width) : 0 }));
      }
      if (window.__headFrames.length < 40) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, panel);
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
    const root = page.locator('#filesRoot');
    await expect(root.locator('[data-fx-src="ph"]')).toBeVisible();
    const m = await headLine(page, '#filesView');
    expect(m.names).toEqual(TABS); // 읽기 이름은 늘 긴 이름
    // 탭 글자는 잰 폭으로 정한다: 412는 긴 이름. 344는 #3398(좁은 폭 ⑤ 칸 여백 축소, ≤380px) 뒤로 [파일] 줄(그림 단추 넷)은 긴 이름도 들어가 긴 이름이고,
    // 글꼴이 넓은 기기에서는 짧은 이름일 수 있다 — 둘 중 하나이고 어느 쪽이든 한 줄·잘림 없음(아래). 짧은 이름 바뀜은 [업무 자료] 344 시험이 본다.
    if (width === 344) expect([TABS, ['파일', '업무', '브리핑']]).toContainEqual(m.texts); else expect(m.texts).toEqual(TABS);
    expect(m.parts).toBe(4); // 원드라이브·구글 드라이브·이 폰·보기
    for (const d of m.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2); // 탭과 같은 줄(세로 가운데가 같음)
    expect(m.tabsLeft).toBe(true);
    expect(m.rightInside).toBe(true);
    expect(m.clipped).toEqual([]);
    expect(m.overflow).toBeLessThanOrEqual(0);
    // 옛 둘째 줄(출처 칩 줄·붙은 [한 칸 | 두 칸])은 없다 — 보기 단추는 하나, 지금 보기 그림 하나만.
    await expect(root.locator('[data-fx-view]')).toHaveCount(1);
    await expect(root.locator('[data-fx-view-seg],[data-fx-one]')).toHaveCount(0);
    // 열 때 한 번에 최종 모양: 처음 보인 그림부터 줄 높이·탭 글자·탭 폭이 한 가지.
    expect(await frames(page)).toHaveLength(1);
    await shot(page, `files-${width}`);
    // 저장소 그림 단추: 누르면 꺼짐/켜짐(지금 칩과 같은 동작) — 구글 드라이브를 끄면 나무에서 그 상자가 빠지고 다시 켜면 돌아온다.
    const gd = root.locator('[data-fx-src="gd"]');
    await expect(gd).toHaveAttribute('aria-pressed', 'true');
    await gd.click();
    await expect(gd).toHaveAttribute('aria-pressed', 'false');
    await expect(root.locator('[data-fx-tree] [data-fx-box="gd"]')).toHaveCount(0);
    await gd.click();
    await expect(gd).toHaveAttribute('aria-pressed', 'true');
    await expect(root.locator('[data-fx-tree] [data-fx-box="gd"]')).toHaveCount(1);
    // [이 폰]은 허락 전이라 흐림 — 누르면 허락 안내(지금 칩과 같은 동작).
    await expect(root.locator('[data-fx-src="ph"]')).toHaveClass(/fx-src-off/);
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
    expect(m2.texts).toEqual(m.texts);
    await view.click();
    await expect(root.locator('[data-fx-pane-i="1"]')).toHaveCount(0);
    await expect(view).toHaveAttribute('aria-label', '보기: 한 칸');
    expect(errors).toEqual([]);
  });
});

const FOLDERS = [libFolder('fa', 'top-a', { name: '가상 A' })];
const DOCS = [libDoc('a-1', 'top-a', { category: '정책', title: '가상 요구안' }), libDoc('m-1', null, { category: '회의' }), libDoc('n-1', null, { category: '교육', title: '가상 교육 자료' })];
for (const width of [412, 344]) test(`폰 ${width}: [업무 자료] 탭 머리 한 줄 = 탭 · [폴더 ▾][분류 ▾] · 분류 단추 글자는 실제 걸린 상태`, async ({ page }) => {
  test.setTimeout(90000);
  const { errors } = await bootLibrary(page, width, { folders: FOLDERS, items: [], docs: DOCS });
  const pick = page.locator('#libraryCategoryPick');
  await expect(pick).toHaveAttribute('data-label', /^분류: /);
  // 처음 상태는 회의만 꺼 둔 기본 — 글자는 앞말 없이 실제 걸린 값, 읽기 이름은 '분류: …'.
  await expect(pick).toHaveText('회의 빼고');
  await expect(pick).toHaveAccessibleName('분류: 회의 빼고');
  const m0 = await headLine(page, '#libraryView'); // 가장 긴 처음 글자에서도 한 줄(344는 짧은 이름 + 좁은 칸 여백)
  for (const d of m0.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2);
  expect(m0.clipped).toEqual([]);
  await pickLibraryCategories(page, []);
  await expect(pick).toHaveText('전체');
  await expect(pick).toHaveAccessibleName('분류: 전체');
  const m = await headLine(page, '#libraryView');
  expect(m.names).toEqual(TABS);
  expect(m.texts).toEqual(width === 344 ? ['파일', '업무', '브리핑'] : TABS);
  expect(m.parts).toBe(2); // [폴더 ▾][분류 ▾]
  for (const d of m.partTops) expect(Math.abs(d)).toBeLessThanOrEqual(2);
  expect(m.tabsLeft).toBe(true);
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

test('폰 412: [브리핑 룸] 탭은 머리 조작이 앱 머리 줄에 있어 탭만 한 줄(자기 머리 줄 자리 없음)', async ({ page }) => {
  test.setTimeout(90000);
  await start(page, 412);
  await openFiles(page, 412);
  await page.locator('#filesView [data-menu-sub-tabs] [data-view="brief"]').click();
  await expect(page.locator('#briefView')).toBeVisible();
  const strip = page.locator('#briefView > [data-menu-sub-tabs]');
  await expect(strip.locator('button')).toHaveText(TABS);
  await expect(page.locator('#briefView [data-sub-tabs-slot]')).toHaveCount(0);
});

test('PC 1280: [파일] 맨 위 줄 한 줄 · 저장소 그림 단추 · 보기 단추 하나(탭은 왼쪽 메뉴 하위 줄)', async ({ page }) => {
  test.setTimeout(90000);
  const { errors } = await start(page, 1280);
  await openFiles(page, 1280);
  const top = page.locator('#filesRoot .fx-top');
  await expect(top.locator('[data-menu-sub-tabs]')).toHaveCount(0);
  await expect(page.locator('#appView > .app-nav [data-nav-sub="files"] .nav-sub-btn')).toHaveText(['업무 자료', '브리핑 룸']);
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

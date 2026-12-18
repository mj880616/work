import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { openHome } from './helpers/home-entry.mjs';
import { innerScrollers, docScroll } from './helpers/one-scroll.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { checkSplit } from './helpers/split-check.mjs';
import { screenFind } from './helpers/screen-find.mjs';
import { clickSheetSub, clickView } from './helpers/shell-navigation.mjs';
import { NOTE_CELLS } from './helpers/note-view.mjs';
// 주소 개편 ② E1(docs/design/domain-move.md 2절): Web2 '아스날' 메뉴(?view=arsenal).
// 메뉴 창 맨 아래(폰)·사이드바 맨 아래 묶음 끝(PC), 경기 자료 app/arsenal/matches.js는 이 화면을 처음 열 때만 한 번 불러온다.
// 시즌·대회 거르기·상대 찾기(S70-57: 맨 위 칸 '아스날에서 찾기'), 목록 → 리뷰(폰은 한 칸 + 뒤로가기 = 목록, PC는 두 칸), 바깥 링크는 https·새 탭.
const context = { window: {} };
runInNewContext(readFileSync(new URL('../../app/arsenal/matches.js', import.meta.url), 'utf8'), context);
// S46-26: 예정 경기 줄(upcoming:true)은 목록·개수에 안 들어가고 목록 위 작은 줄로만 보인다(오늘(한국) 이후만).
const ALL = context.window.ARSENAL_MATCHES.filter(m => m.upcoming !== true);
// 화면 시계는 openHome이 고정한다(PAGE_NOW). '오늘'도 그 시계로 센다 — 실제 날짜로 세면 예정 경기 날이 지날 때마다 시험이 깨졌다(11/23 CI, 3 대 2).
const PAGE_NOW = '2026-10-06T01:00:00Z';
const kstToday = new Date(Date.parse(PAGE_NOW) + 9 * 3600e3).toISOString().slice(0, 10);
const NEXT = context.window.ARSENAL_MATCHES.filter(m => m.upcoming === true && m.date >= kstToday);
const newest = [...ALL].sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id))[0];

// 요청 #3942: 승패를 가른 핵심·아르테타의 선택·다음 경기에서 볼 것 — 늘 펼친 칸(제목 + 글머리 목록, summary 없음), 화면에 보임.
const OPEN_KEYS = ['decisive', 'arteta', 'nextWatch'];
async function expectOpenSections(page) {
  for (const key of OPEN_KEYS) {
    const sec = review(page).locator(`.ars-sec[data-ars-sec="${key}"]`);
    await expect(sec).toHaveJSProperty('tagName', 'SECTION');
    await expect(sec.locator('summary')).toHaveCount(0);
    await expect(sec.locator('.ars-sec-title')).toBeVisible();
    await expect(sec.locator('ul > li').first()).toBeVisible();
  }
}

async function start(page, width) {
  const errors = [], data = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  page.on('request', r => { if (new URL(r.url()).pathname.endsWith('/arsenal/matches.js')) data.push(r.url()); });
  await page.setViewportSize({ width, height: 900 });
  await openHome(page, { now: PAGE_NOW });
  return { errors, data };
}
async function openArsenal(page, width) {
  if (width <= 760) {
    // NAV-파일·읽기합침: [아스날]은 [읽기] 칸 안 하위 줄(폰은 [읽기] 화면 맨 위 하위 탭).
    await page.locator('#mobileMenuTab').click();
    await clickSheetSub(page, 'arsenal');
  } else await clickView(page, 'arsenal'); // RLN1: 왼쪽 [읽기] 줄 '읽을 거리' → 제목 고르기 [아스날]
  await expect(page.locator('#arsenalView')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('arsenal');
}
const rows = page => page.locator('#arsenalRoot [data-ars-row]');
const review = page => page.locator('#arsenalRoot [data-ars-review]');
const noWideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('아스날 폰 390: 메뉴 창 맨 아래에서 열고, 자료는 그때 한 번만 받고, 거르기·리뷰·뒤로가기', async ({ page }) => {
  const f = await start(page, 390);
  expect(f.data).toEqual([]); // 첫 화면은 경기 자료를 받지 않는다.
  await openArsenal(page, 390);
  await expect(rows(page)).toHaveCount(ALL.length);
  await expect(page.locator('#arsenalRoot [data-ars-count]')).toHaveText(`경기 ${ALL.length}`);
  await expect(page.locator('#arsenalRoot [data-ars-upcoming]')).toHaveCount(NEXT.length);
  if (NEXT.length) await expect(page.locator('#arsenalRoot [data-ars-upcoming]').first()).toContainText(/^예정 · \d{1,2}\.\d{1,2}\.\([일월화수목금토]\)/);
  expect(f.data).toHaveLength(1);
  expect(f.data[0]).toMatch(/\/app\/arsenal\/matches\.js(\?|$)/);
  // 폰은 목록이 먼저(리뷰 칸은 닫혀 있음).
  await expect(review(page)).toBeHidden();
  await page.locator('#arsenalRoot [data-ars-season]').selectOption('2025-26');
  await expect(rows(page)).toHaveCount(53);
  await page.locator('#arsenalRoot [data-ars-competition]').selectOption('Premier League');
  await expect(rows(page)).toHaveCount(38);
  await expect(page.locator('#arsenalRoot [data-ars-competition] option:checked')).toHaveText('프리미어리그');
  await page.locator('#arsenalRoot [data-ars-competition]').selectOption('UEFA Champions League');
  await expect(rows(page)).toHaveCount(15);
  await (await screenFind(page)).fill('아틀레티코');
  await expect(rows(page)).toHaveCount(3);
  await (await screenFind(page)).fill('없는팀');
  await expect(rows(page)).toHaveCount(0);
  await expect(page.locator('#arsenalRoot [data-wait-empty]')).toHaveText('맞는 경기 없음');
  await (await screenFind(page)).fill('');
  await page.locator('#arsenalRoot [data-ars-competition]').selectOption('Premier League');
  // 줄을 누르면 리뷰 한 칸(목록 숨김), 득점·도움, 판정, 첫 묶음만 펼침.
  await page.getByRole('button', { name: '크리스털 팰리스 1-2 아스날 리뷰 보기' }).click();
  await expect(review(page)).toBeVisible();
  await expect(page.locator('#arsenalRoot [data-ars-list]')).toBeHidden();
  await expect(review(page).locator('.ars-score-num')).toHaveText('1–2');
  await expect(review(page)).toContainText('38R');
  await expect(review(page).getByRole('region', { name: '득점·도움 기록' })).toBeVisible();
  await expect(review(page).locator('.ars-sec')).toHaveCount(4);
  // 요청 #3942: '경기 한눈에 보기'만 접는 칸(처음 펼침). 나머지 셋은 늘 펼친 칸 — 접기 단추(summary) 없음, 내용은 글머리 목록.
  await expect(review(page).locator('details.ars-sec')).toHaveCount(1);
  await expect(review(page).locator('details.ars-sec[open]')).toHaveAttribute('data-ars-sec', 'summary');
  await expectOpenSections(page);
  for (const link of await review(page).locator('a').all()) {
    expect(await link.getAttribute('href')).toMatch(/^https:\/\//);
    await expect(link).toHaveAttribute('target', '_blank');
    await expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  }
  expect(await noWideScroll(page)).toBe(true);
  // 뒤로가기 한 번 = 목록(거르기 그대로).
  await page.goBack();
  await expect(review(page)).toBeHidden();
  await expect(rows(page)).toHaveCount(38);
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('arsenal');
  // [‹ 목록] 버튼도 같은 일.
  await rows(page).first().click();
  await page.locator('#arsenalRoot [data-ars-back]').click();
  await expect(rows(page).first()).toBeVisible();
  // 다른 화면에 갔다 와도 자료는 다시 받지 않는다.
  await page.locator('.mobile-tabs [data-view="home"]').click();
  await expect(page.locator('#homeView')).toBeVisible();
  await openArsenal(page, 390);
  expect(f.data).toHaveLength(1);
  expect(await noWideScroll(page)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('아스날 PC 1280: 왼쪽 메뉴 [읽기] 아래 하위 줄에서 열고, 목록·리뷰 두 칸, 맨 위 경기가 골라져 있음', async ({ page }) => {
  const f = await start(page, 1280);
  // NAV-파일·읽기합침: [아스날]은 왼쪽 메뉴 [읽기] 아래 하위 줄 맨 끝.
  // RLN1(2026-12-10 사용자 결정, 요청 4014): 왼쪽 [읽기] 아래 줄은 [읽을 거리·저장한 글·밑줄·메모] — 아스날은 '읽을 거리' 줄이 맡는 화면(제목 고르기).
  await expect(page.locator('#appView>.app-nav [data-nav-sub="note"] .nav-sub-btn')).toHaveText(NOTE_CELLS);
  expect(f.data).toEqual([]);
  await openArsenal(page, 1280);
  await expect(rows(page)).toHaveCount(ALL.length);
  await expect(review(page)).toBeVisible();
  await expect(page.locator('#arsenalRoot [data-ars-list]')).toBeVisible();
  await expect(review(page)).toHaveAttribute('data-ars-review', newest.id);
  await expect(rows(page).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#arsenalRoot [data-ars-back]')).toHaveCount(0);
  await expectOpenSections(page);
  await page.locator('#arsenalRoot [data-ars-season]').selectOption('2025-26');
  await page.locator('#arsenalRoot [data-ars-competition]').selectOption('UEFA Champions League');
  await page.locator('#arsenalRoot [data-ars-row]').filter({ hasText: '파리 생제르맹' }).click();
  await expect(review(page)).toContainText('결과 패');
  await expect(review(page).locator('.ars-score-num')).toHaveText('1–1');
  await expect(review(page).locator('[data-ars-media] a').first()).toHaveAttribute('href', /^https:\/\//);
  // 고른 경기가 거르기에서 빠지면 남은 목록의 맨 위.
  await (await screenFind(page)).fill('아틀레티코');
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).first()).toHaveAttribute('aria-pressed', 'true');
  await expect(review(page)).toContainText('아틀레티코');
  // 두 칸이 나란히(목록 왼쪽, 리뷰 오른쪽).
  const [list, detail] = await Promise.all(['[data-ars-list]', '[data-ars-detail]'].map(s => page.locator('#arsenalRoot ' + s).boundingBox()));
  expect(list.x + list.width).toBeLessThanOrEqual(detail.x + 1);
  expect(detail.width).toBeGreaterThan(list.width);
  expect(await noWideScroll(page)).toBe(true);
  expect(f.data).toHaveLength(1);
  expect(f.errors).toEqual([]);
});

// UI-칸안스크롤하나로(2026-10-30 사용자 결정, 시안 A + 접힘 표시) — SPL1 두칸따로(2026-12-12 사용자 요청 4264번): 목록·리뷰 두 칸은 각자 붙은 칸,
// 길면 그 칸 안에서만 스크롤(문서·옆 칸으로 번지지 않음). 칸 안에 또 작은 스크롤 상자는 없다.
test('아스날 PC 1440: 목록·리뷰 칸이 각자 스크롤, 아래쪽 옛 경기를 눌러도 리뷰가 바로 보이고, 접힌 칸에 펼침 표시', async ({ page }) => {
  const f = await start(page, 1440);
  await openArsenal(page, 1440);
  await expect(rows(page)).toHaveCount(ALL.length);
  await expect(review(page)).toBeVisible();
  // 붙은 칸 말고는 따로 스크롤 상자가 없고, 가로 넘김이 없다. 목록 칸은 붙은 칸(경기가 많아 칸 안에서 스크롤).
  expect(await innerScrollers(page, '#arsenalView')).toEqual([]);
  const d = await docScroll(page);
  expect(d.wide).toBeLessThanOrEqual(0);
  const list = page.locator('#arsenalRoot [data-ars-list]');
  await expect.poll(() => list.evaluate(e => e.closest('.kptu-follow-pane') ? getComputedStyle(e.closest('.kptu-follow-pane')).overflowY : 'none')).toBe('auto');
  // 맨 아래 옛 경기를 누르면 리뷰가 화면 안에(머리부터) 보인다. 문서는 내려가지 않는다(목록 칸 안에서만 내려감).
  const last = rows(page).last();
  await last.scrollIntoViewIfNeeded(); await last.click();
  await expect(review(page)).toHaveAttribute('data-ars-review', await last.getAttribute('data-ars-row'));
  expect(await list.evaluate(e => e.closest('.kptu-follow-pane').scrollTop)).toBeGreaterThan(500);
  await expect(review(page)).toBeInViewport();
  const head = await review(page).boundingBox();
  expect(head.y).toBeGreaterThanOrEqual(0); expect(head.y).toBeLessThan(200);
  // 접힌 칸 제목 앞 펼침 표시: 공용 꺾쇠(S51-33 UI-접기꺾쇠) — 접힘 ⌄, 펼침 ⌃(180도). 기본 표시는 숨김.
  const mark = s => { const c = getComputedStyle(s, '::before'); return { mask: (c.webkitMaskImage || c.maskImage || '').includes('svg'), turn: c.transform }; };
  const marks = await review(page).locator('details.ars-sec').evaluateAll((list, f) => list.map(d => ({ open: d.open, ...(new Function('return ' + f)())(d.querySelector('summary')) })), mark.toString());
  expect(marks.length).toBe(1);
  for (const m of marks) { expect(m.mask).toBe(true); expect(m.turn).toBe(m.open ? 'matrix(-1, 0, 0, -1, 0, 0)' : 'none'); }
  // 한눈에 보기는 지금처럼 접고 펼 수 있다(접힘 ⌄ / 펼침 ⌃). 늘 펼친 셋은 그대로 보인다.
  const fold = review(page).locator('details.ars-sec[data-ars-sec="summary"]'), toggle = fold.locator('summary');
  await toggle.click(); await expect(fold).not.toHaveAttribute('open', '');
  await expect.poll(() => toggle.evaluate(s => getComputedStyle(s, '::before').transform)).toBe('none');
  await toggle.click(); await expect(fold).toHaveAttribute('open', '');
  await expect.poll(() => toggle.evaluate(s => getComputedStyle(s, '::before').transform)).toBe('matrix(-1, 0, 0, -1, 0, 0)');
  await expectOpenSections(page);
  expect(f.errors).toEqual([]);
});

// UI-칸폭끌기전수(요청함 10/30 10:29): PC 목록 | 리뷰 사이 경계를 끌어 폭을 바꾸고, 폭은 서버(view_prefs.split_ratio.arsenal)에 기억한다.
test('아스날 PC 1440: 목록 | 리뷰 경계 끌기·키보드·새로고침 유지·두 번 눌러 기본', async ({ page }) => {
  const server = await installViewPrefsServer(page);
  const f = await start(page, 1440);
  const open = async () => { await openArsenal(page, 1440); await expect(review(page)).toBeVisible(); };
  await open();
  await checkSplit(page, { container: '#arsenalRoot .ars-body', left: ':scope>.ars-list', right: ':scope>.ars-detail', name: 'arsenal', share: 1 / 3, server, reopen: open });
  expect(f.errors).toEqual([]);
});

// APP-아스날위젯알차게(S48-55): 폰 위젯 '지난 경기' 줄 → ?view=arsenal&match=<id>로 그 경기 리뷰가 바로 열리고, 새로고침해도 같은 리뷰(자리 기억).
const OLD = ALL.find(m => m.title === '크리스털 팰리스 1-2 아스날');
test('아스날 폰 390: 주소의 match로 그 경기 리뷰가 바로 열리고, 뒤로가기 = 목록', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 900 });
  await openHome(page, { query: `?view=arsenal&match=${OLD.id}` });
  await expect(review(page)).toBeVisible();
  await expect(review(page).locator('.ars-score-num')).toHaveText('1–2');
  await expect.poll(() => new URL(page.url()).searchParams.get('match')).toBe(OLD.id);
  await page.reload();
  await expect(review(page)).toBeVisible();
  await expect(review(page).locator('.ars-score-num')).toHaveText('1–2');
  await page.locator('#arsenalRoot [data-ars-back]').click();
  await expect(rows(page).first()).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('match')).toBe(null);
  expect(errors).toEqual([]);
});

test('아스날 PC 1280: 주소의 match 경기가 골라져 있고, 다른 경기를 누르면 주소도 바뀌고, 없는 id는 맨 위 경기', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await openHome(page, { query: `?view=arsenal&match=${OLD.id}` });
  await expect(page.locator(`#arsenalRoot [data-ars-row="${OLD.id}"]`)).toHaveAttribute('aria-pressed', 'true');
  await expect(review(page).locator('.ars-score-num')).toHaveText('1–2');
  await page.locator(`#arsenalRoot [data-ars-row="${newest.id}"]`).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('match')).toBe(newest.id);
  await page.evaluate(() => { const u = new URL(location.href); u.searchParams.set('match', 'no-such-match'); history.replaceState(history.state, '', u); });
  await page.reload();
  await expect(page.locator('#arsenalView')).toBeVisible();
  await expect(page.locator(`#arsenalRoot [data-ars-row="${newest.id}"]`)).toHaveAttribute('aria-pressed', 'true');
});

// 요청 #3942: 폰 412에서도 세 칸(승패를 가른 핵심·아르테타의 선택·다음 경기에서 볼 것)은 접기 단추 없이 늘 펼쳐져 있고 가로로 넘치지 않는다.
test('아스날 폰 412: 리뷰의 세 칸은 늘 펼침(글머리 목록), 한눈에 보기만 접는 칸', async ({ page }) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.setViewportSize({ width: 412, height: 915 });
  await openHome(page, { query: `?view=arsenal&match=${newest.id}` });
  await expect(review(page)).toHaveAttribute('data-ars-review', newest.id);
  await expect(review(page).locator('details.ars-sec')).toHaveCount(1);
  await expect(review(page).locator('details.ars-sec[open]')).toHaveAttribute('data-ars-sec', 'summary');
  await expectOpenSections(page);
  expect(await noWideScroll(page)).toBe(true);
  expect(errors).toEqual([]);
});

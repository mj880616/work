import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { noticeText } from './helpers/small-notice.mjs';
import { pickNowGroup } from './helpers/now-tabs.mjs';
import { clickSheetSub } from './helpers/shell-navigation.mjs';
// V89-HL2 읽기 형광펜·메모 ①(사용자 결정 2026-12-08, 결정 G, 시안 docs/design/approved/read-highlight-memo-bookmark.html 1-가).
// 실제 앱 CSS로 띄운 읽을 거리 글에서:
//  ① 폰 412(손가락 기기): 글을 고르면 뜨는 줄 = 한 줄 [형광펜 여덟 색][메모][⋯], 폭 380px 안. [밑줄 저장]·✕·'선택한 글' 글자는 없다.
//  ② 색 칠하기(진한 색 포함) → 서버에 그 색, 글 안에 그 색. 다시 불러온 뒤에도 그대로. 칠한 곳을 고르면 ⋯ [삭제] → 지움.
//  ③ [메모] → 한 줄 입력 → 메모 표(app_memos)에 고른 글 사본과 함께, 같은 곳이 마지막 색으로 칠해지고 문단 아래 메모 한 줄(길면 …, 누르면 펼침).
//     다시 불러온 뒤에도 문단 아래 그대로. 메모 글자는 글 칸 글자에 섞이지 않는다(칠한 자리 계산이 그대로).
//  ④ 서버가 새 세 색을 아직 거절하면(DB 적용 전) 깨지지 않고 한 줄 안내만, 옛 다섯 색은 그대로 된다.
//  ⑤ PC 1280: 같은 한 줄, ⋯ 안 = 복사·공유·노트로, Esc로 목록 → 줄 차례로 닫힘.
// 서버는 흉내(app_news_highlights·app_memos만 기억), 글은 모두 가상.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const KO = 'a2000000-0000-4000-8000-000000000002';
const QUOTE = '권력의 냉소를 받아들이지 않는다.';
const QUOTE_LINE = '첫 문장이 여기 있어요. ' + QUOTE + ' 끝 문장이에요.';
const SECOND = '둘째 문단도 가상의 글이에요. 여기에는 다른 이야기가 이어져요.';
const LONG_MEMO = '다음 모임 때 다시 확인하기 — 회의 시간을 늦추자는 의견과 장소를 돌아가며 정하자는 의견을 함께 적어 두기';
const post = { id: KO, source_key: 'ex-a', kind: 'statement', lang: 'ko', title: '가상 글 2', title_ko: null, url: 'https://example.org/statement/2', published_at: '2026-10-06T00:30:00Z', fetched_at: '2026-10-06T00:40:00Z', summary_ko: '가상 요약.', key_sentences: [], has_body: true, author: null, body_ko: null };
const SOURCES = [{ key: 'ex-a', name: '가상매체', group: 'labor', lang: 'ko' }];
const DETAIL = { level: 'full', summary: '가상 상세 요약.', key_sentences: [], relevance: null, implications: { kptu: '가상 시사점.', labor: '' }, related: [], generated_at: '2026-10-06T01:00:00Z', context_at: null };

async function server(page, { refuseNew = false } = {}) {
  const s = { hl: [], hlPosts: [], hlDeletes: [], memos: [], memoPosts: [], refuseNew };
  let n = 0;
  await page.route(SB + '/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, method = req.method();
    const ok = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const body = req.postDataJSON?.() ?? null;
    const idOf = () => (u.searchParams.get('id') || '').replace(/^eq\./, '');
    if (p === '/functions/v1/outside-feed') return ok({ ok: true, sources: SOURCES });
    if (p === '/functions/v1/news-feed') return ok({ ok: true, sources: [], limits: {} });
    if (p === '/functions/v1/ai-assist') return body?.kind === 'now_detail' ? ok({ ok: true, kind: 'now_detail', detail: DETAIL, stale: false }) : ok({ ok: true, ran: false, added: 0 });
    const table = p.startsWith('/rest/v1/') ? p.slice('/rest/v1/'.length) : '';
    if (table === 'app_outside_articles') return ok([post]);
    if (table === 'app_outside_article_bodies') return ok([{ state: 'ok', reason: null, blocks: [{ t: 'p', text: QUOTE_LINE }, { t: 'p', text: SECOND }] }]);
    if (table === 'app_news_highlights') {
      const tooNew = c => s.refuseNew && /^deep_/.test(c || '');
      if (method === 'POST') {
        if (tooNew(body.mark_color)) return ok({ code: '23514', message: 'new row violates check constraint "app_news_highlights_mark_check"' }, 400);
        const row = { ...body, id: 'b3000000-0000-4000-8000-0000000000' + String(++n).padStart(2, '0'), created_at: `2026-12-08T01:${String(n).padStart(2, '0')}:00Z`, updated_at: `2026-12-08T01:${String(n).padStart(2, '0')}:00Z` };
        s.hlPosts.push(body); s.hl.unshift(row); return ok([row], 201);
      }
      if (method === 'PATCH') { if (tooNew(body.mark_color)) return ok({ code: '23514' }, 400); const h = s.hl.find(x => x.id === idOf()); if (h) Object.assign(h, body); return ok(h ? [h] : []); }
      if (method === 'DELETE') { s.hlDeletes.push(idOf()); s.hl = s.hl.filter(x => x.id !== idOf()); return route.fulfill({ status: 204 }); }
      return ok(s.hl);
    }
    if (table === 'app_memos') {
      if (method === 'POST') {
        const row = { id: 'c4000000-0000-4000-8000-0000000000' + String(++n).padStart(2, '0'), target_type: body.target_type, target_id: body.target_id, target_title: body.target_title ?? null, body: body.body, quote: body.quote ?? null, kind: body.kind ?? null, created_at: `2026-12-08T02:${String(n).padStart(2, '0')}:00Z`, updated_at: `2026-12-08T02:${String(n).padStart(2, '0')}:00Z` };
        s.memoPosts.push(body); s.memos.unshift(row); return ok([row], 201);
      }
      if (method === 'DELETE') { const id = idOf(), had = s.memos.some(m => m.id === id); s.memos = s.memos.filter(m => m.id !== id); return ok(had ? [{ id }] : []); }
      return ok(s.memos);
    }
    if (table === 'app_outside_reads' || table === 'app_feed_reads') return method === 'POST' ? route.fulfill({ status: 201 }) : ok([]);
    if (table === 'app_outside_sources') return ok(SOURCES.map(x => ({ source_key: x.key, enabled: true, last_ok_at: '2026-10-05T09:07:00Z', last_error: null })));
    if (table === 'app_outside_seen') return ok([{ seen_at: '2026-10-06T00:00:00Z' }]);
    if (table === 'app_now_signals' || table === 'app_outside_now_signals') return method === 'POST' ? route.fulfill({ status: 201 }) : ok([]);
    if (table.startsWith('app_now_') || table.startsWith('app_news_') || table.startsWith('app_outside_') || table === 'app_notes' || table === 'app_note_comments') return ok([]);
    return route.fallback();
  });
  return s;
}
const root = page => page.locator('#outsideRoot');
const nd = page => root(page).locator('[data-now-detail] .nd');
const prose = page => nd(page).locator('[data-nd-prose]');
const bar = page => page.locator('div[data-hl-bar]');
async function openArticle(page, width) {
  if (width <= 760) {
    await page.locator('#mobileMenuTab').click();
    await clickSheetSub(page, 'outside');
  } else await page.locator('#appView>.app-nav').locator('.nav-btn[data-menu-id="read"]').click();
  await expect(page.locator('#outsideView')).toBeVisible();
  await pickNowGroup(page, 'movement');
  await root(page).locator(`[data-os-list] [data-nw-key="outside:${KO}"] .now-open`).click();
  await expect(prose(page).locator('p').first()).toHaveText(QUOTE_LINE);
}
async function start(page, width, opts) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.addInitScript(() => {
    window.__copied = []; window.__shared = [];
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async t => { window.__copied.push(t); }, write: async () => {} } });
    Object.defineProperty(navigator, 'share', { configurable: true, writable: true, value: async d => { window.__shared.push(d); } });
  });
  await openHome(page);
  const s = await server(page, opts);
  await openArticle(page, width);
  return { errors, s };
}
// 손가락 기기에서 고르기: 글자 위를 실제 터치(touchstart·touchend)로 누른 뒤, 기기가 고르기 손잡이로 넓히는 것과 같은 고른 범위를 만든다
// (headless 브라우저는 길게 눌러 고르기 손잡이를 띄우지 않는다 — 고른 범위는 선택 API, 누르기는 진짜 터치 이벤트).
async function touchPick(page, text, { nth = 0 } = {}) {
  const spot = await page.evaluate(({ t, nth }) => {
    const ps = document.querySelectorAll('#outsideRoot [data-now-detail] [data-nd-prose] p');
    const walker = document.createTreeWalker(ps[nth], NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const i = node.data.indexOf(t);
      if (i < 0) continue;
      // 손가락은 칠하지 않은 글자 위(칠한 곳을 누르면 그 형광 메뉴가 열린다 — 고르기는 길게 누르기).
      const r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 1);
      const first = ps[nth].firstChild, fr = document.createRange(); fr.setStart(first.nodeType === 3 ? first : first.firstChild, 0); fr.setEnd(first.nodeType === 3 ? first : first.firstChild, 1);
      const b = (node.parentElement.closest('mark') ? fr : r).getClientRects()[0];
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
    return null;
  }, { t: text, nth });
  expect(spot).not.toBeNull();
  await page.touchscreen.tap(spot.x, spot.y);
  await page.evaluate(({ t, nth }) => {
    const ps = document.querySelectorAll('#outsideRoot [data-now-detail] [data-nd-prose] p');
    const walker = document.createTreeWalker(ps[nth], NodeFilter.SHOW_TEXT);
    let from = null, acc = '';
    const nodes = [];
    for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node);
    const full = nodes.map(n => n.data).join(''), at = full.indexOf(t);
    const pos = k => { let a = 0; for (const n of nodes) { if (k <= a + n.data.length) return [n, k - a]; a += n.data.length; } return null; };
    from = pos(at); acc = pos(at + t.length);
    const r = document.createRange(); r.setStart(...from); r.setEnd(...acc);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  }, { t: text, nth });
  await expect(bar(page)).toBeVisible();
}
// 줄이 한 줄인가: 보이는 모든 칸의 세로 가운데가 같고, 줄 높이가 칸 하나 높이 안쪽.
async function oneLine(page) {
  return page.evaluate(() => {
    const b = document.querySelector('div[data-hl-bar]');
    const kids = [...b.querySelectorAll('.ui-swatch, :scope > .hl-bar-act')].filter(x => x.offsetParent && !x.closest('[hidden]'));
    const mids = kids.map(x => { const r = x.getBoundingClientRect(); return Math.round(r.top + r.height / 2); });
    const r = b.getBoundingClientRect();
    return { count: kids.length, rows: new Set(mids.map(m => Math.round(m / 4))).size, spread: Math.max(...mids) - Math.min(...mids), width: r.width, height: r.height, right: r.right, left: r.left };
  });
}
// 다시 불러오기: 앱이 같은 글 상세를 다시 연다(주소에 남은 보기). 안 열렸으면 목록에서 다시 연다.
async function reload(page, width) {
  await page.reload();
  try { await expect(prose(page).locator('p').first()).toHaveText(QUOTE_LINE, { timeout: 15000 }); }
  catch { await openArticle(page, width); }
}
const markBg = page => prose(page).locator('mark.hl-mark').first().evaluate(m => getComputedStyle(m).backgroundColor);

test.describe('폰 412 손가락', () => {
  test.use({ hasTouch: true, isMobile: true });
  test('한 줄 창(380px 안) · 진한 색 칠하기 · 다시 불러와도 그대로 · ⋯ 삭제', async ({ page }) => {
    test.setTimeout(120000);
    const { errors, s } = await start(page, 412);
    await touchPick(page, QUOTE);
    // 한 줄 = 여덟 색 + [메모] + ⋯. 옛 [밑줄 저장]·✕·'선택한 글' 글자는 없다.
    await expect(bar(page).locator('.ui-swatch')).toHaveCount(8);
    await expect(bar(page).getByRole('button', { name: '메모', exact: true })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '선택한 글 메뉴' })).toBeVisible();
    await expect(bar(page).getByRole('button', { name: '밑줄 저장' })).toHaveCount(0);
    await expect(bar(page).getByRole('button', { name: '선택 끝내기' })).toHaveCount(0);
    await expect(bar(page)).not.toContainText('선택한 글');
    const line = await oneLine(page);
    expect(line.count).toBe(10);
    expect(line.spread).toBeLessThanOrEqual(2);
    expect(line.width).toBeLessThanOrEqual(380);
    expect(line.height).toBeLessThanOrEqual(44);
    expect(line.left).toBeGreaterThanOrEqual(0); expect(line.right).toBeLessThanOrEqual(412);
    const names = await bar(page).locator('.ui-swatch').evaluateAll(xs => xs.map(x => x.getAttribute('aria-label')));
    expect(names).toEqual(['형광펜 노랑', '형광펜 초록', '형광펜 파랑', '형광펜 분홍', '형광펜 주황', '형광펜 진한 초록', '형광펜 진한 파랑', '형광펜 진한 분홍']);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/hl-bar-412.png` });

    // 진한 파랑을 손가락으로 누르면 그 색으로 칠한다(서버에 그 색, 글 안에 그 색).
    await bar(page).getByRole('button', { name: '형광펜 진한 파랑' }).tap();
    await expect.poll(() => s.hlPosts.length).toBe(1);
    expect(s.hlPosts[0]).toMatchObject({ source_type: 'outside', source_id: KO, quote: QUOTE, mark_kind: 'highlight', mark_color: 'deep_blue', memo: null });
    await expect(bar(page)).toBeHidden();
    const mark = prose(page).locator('mark.hl-mark');
    await expect(mark).toHaveText(QUOTE);
    await expect(mark).toHaveClass(/hl-c-deep-blue/);
    const deep = await markBg(page);
    expect(deep).not.toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    await expect(prose(page).locator('p').first()).toHaveText(QUOTE_LINE); // 글자는 그대로

    // 다시 불러와도 그대로(서버 줄).
    await reload(page, 412);
    await expect(prose(page).locator('mark.hl-mark')).toHaveText(QUOTE);
    await expect(prose(page).locator('mark.hl-mark')).toHaveClass(/hl-c-deep-blue/);
    expect(await markBg(page)).toBe(deep);

    // 칠한 곳을 다시 고르면 ⋯ 안에 [삭제] → 지운다(되돌리기 알림).
    await touchPick(page, QUOTE);
    await expect(bar(page).getByRole('button', { name: '형광펜 진한 파랑' })).toHaveAttribute('aria-pressed', 'true');
    await bar(page).getByRole('button', { name: '선택한 글 메뉴' }).tap();
    const more = bar(page).locator('.hl-bar-more');
    await expect(more).toBeVisible();
    await expect(more.locator('button:visible')).toHaveText(['복사', '공유', '노트로', '삭제']);
    const mb = await more.boundingBox();
    expect(mb.x).toBeGreaterThanOrEqual(0); expect(mb.x + mb.width).toBeLessThanOrEqual(412);
    await more.getByRole('button', { name: '삭제' }).tap();
    await expect.poll(() => s.hlDeletes.length).toBe(1);
    await expect(prose(page).locator('mark.hl-mark')).toHaveCount(0);
    await expect.poll(() => noticeText(page)).toContain('형광펜을 삭제했어요');
    await reload(page, 412);
    await expect(prose(page).locator('mark.hl-mark')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('[메모] → 메모 표에 고른 글과 함께, 그 자리 칠함 + 문단 아래 한 줄(…, 누르면 펼침), 다시 불러와도 그대로', async ({ page }) => {
    test.setTimeout(120000);
    const { errors, s } = await start(page, 412);
    await touchPick(page, QUOTE);
    await bar(page).getByRole('button', { name: '메모', exact: true }).tap();
    const field = page.locator('#kptuAskField');
    await expect(field).toBeVisible();
    await field.fill(LONG_MEMO);
    await page.locator('.kptu-ask-actions').getByRole('button', { name: '저장' }).tap();
    await expect.poll(() => s.memoPosts.length).toBe(1);
    expect(s.memoPosts[0]).toMatchObject({ target_type: 'outside', target_id: KO, body: LONG_MEMO, quote: QUOTE });
    await expect.poll(() => noticeText(page)).toContain('메모를 남겼어요');
    // 같은 곳을 마지막 색(처음은 노랑)으로 칠한다.
    await expect.poll(() => s.hlPosts.length).toBe(1);
    expect(s.hlPosts[0]).toMatchObject({ quote: QUOTE, mark_kind: 'highlight', mark_color: 'yellow' });
    const p1 = prose(page).locator('p').first();
    const memoLine = p1.locator('.hl-memo-line');
    await expect(memoLine).toHaveCount(1);
    await expect(memoLine).toHaveAttribute('data-memo', LONG_MEMO);
    await expect(memoLine).toHaveAttribute('aria-expanded', 'false');
    // 메모 글자는 글 칸 글자에 섞이지 않는다(형광 자리 계산·복사 글이 그대로).
    await expect(p1).toHaveText(QUOTE_LINE);
    // 접힘: 한 줄(…), 누르면 펼침(여러 줄).
    const h1 = (await memoLine.boundingBox()).height;
    await memoLine.tap();
    await expect(memoLine).toHaveAttribute('aria-expanded', 'true');
    expect((await memoLine.boundingBox()).height).toBeGreaterThan(h1 * 1.5);
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/hl-memo-412.png` });

    await reload(page, 412);
    await expect(prose(page).locator('p').first().locator('.hl-memo-line')).toHaveAttribute('data-memo', LONG_MEMO);
    await expect(prose(page).locator('p').first().locator('mark.hl-mark')).toHaveText(QUOTE);
    await expect(prose(page).locator('p').nth(1).locator('.hl-memo-line')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('서버가 새 세 색을 아직 거절하면 한 줄 안내만, 옛 색은 그대로 칠해짐', async ({ page }) => {
    test.setTimeout(90000);
    const { errors, s } = await start(page, 412, { refuseNew: true });
    await touchPick(page, QUOTE);
    await bar(page).getByRole('button', { name: '형광펜 진한 초록' }).tap();
    await expect.poll(() => noticeText(page)).toContain('이 색은 아직 저장되지 않아요');
    await expect(prose(page).locator('mark.hl-mark')).toHaveCount(0);
    await touchPick(page, QUOTE);
    await bar(page).getByRole('button', { name: '형광펜 주황' }).tap();
    await expect.poll(() => s.hlPosts.length).toBe(1);
    await expect(prose(page).locator('mark.hl-mark')).toHaveClass(/hl-c-orange/);
    expect(errors).toEqual([]);
  });
});

test('PC 1280: 같은 한 줄, ⋯ 안 복사·공유·노트로, Esc는 목록 → 줄 차례로 닫음', async ({ page }) => {
  test.setTimeout(90000);
  const { errors } = await start(page, 1280);
  await prose(page).locator('p').first().evaluate(el => {
    const node = [...el.childNodes].find(n => n.nodeType === 3 && n.data.includes('권력의'));
    const i = node.data.indexOf('권력의'), r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + '권력의 냉소를'.length);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  });
  await expect(bar(page)).toBeVisible();
  const line = await oneLine(page);
  expect(line.count).toBe(10);
  expect(line.spread).toBeLessThanOrEqual(2);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/hl-bar-1280.png` });
  await bar(page).getByRole('button', { name: '선택한 글 메뉴' }).click();
  const more = bar(page).locator('.hl-bar-more');
  await expect(more.locator('button:visible')).toHaveText(['복사', '공유', '노트로']);
  // 메뉴 줄은 서로 겹치지 않는다(한 줄을 누르면 그 줄만).
  const rows = await more.locator('button:visible').evaluateAll(bs => bs.map(b => b.getBoundingClientRect()).map(r => ({ top: r.top, bottom: r.bottom, h: r.height })));
  for (let i = 1; i < rows.length; i++) expect(rows[i].top).toBeGreaterThanOrEqual(rows[i - 1].bottom - 0.5);
  for (const r of rows) expect(r.h).toBeGreaterThanOrEqual(24);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/hl-more-1280.png` });
  await more.getByRole('button', { name: '복사' }).click();
  await expect.poll(() => page.evaluate(() => window.__copied.at(-1) ?? '')).toContain('권력의 냉소를');
  await expect(bar(page)).toBeHidden();
  await prose(page).locator('p').first().evaluate(el => {
    const node = [...el.childNodes].find(n => n.nodeType === 3 && n.data.includes('권력의'));
    const i = node.data.indexOf('권력의'), r = document.createRange(); r.setStart(node, i); r.setEnd(node, i + 3);
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
  });
  await expect(bar(page)).toBeVisible();
  await bar(page).getByRole('button', { name: '선택한 글 메뉴' }).click();
  await expect(more).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(more).toBeHidden();
  await expect(bar(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(bar(page)).toBeHidden();
  expect(errors).toEqual([]);
});

import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { pickNowGroup } from './helpers/now-tabs.mjs';
import { clickSheetSub } from './helpers/shell-navigation.mjs';
// A29(요청 4189번, 사용자 결정 2026-12-12): 글을 열 때는 AI(ai-assist now_detail)를 부르지 않고 원문만 그대로 보인다.
// 원문 칸 아래 작은 칩 [요약]·[시사점]을 누를 때만 한 번 부르고(누른 칸만 펼침), 받은 답·저장본이 있으면 다시 열어도 부르지 않는다.
// ① 열 때 AI 0번 · 칩 둘 접힘 · 요약·시사점 칸 없음 · 원문은 한 번에(다시 그려 흔들리지 않음)
// ② [요약]을 누르면 1번(기다리는 동안 그 칸에만 회색 칸) → 요약만 펼침, [시사점]은 접힌 채 → [시사점]을 눌러도 다시 부르지 않음
// ③ 떠났다 다시 열면 접힌 채, 눌러도 0번 · ④ 서버 저장본이 있는 글은 열 때도 눌러도 0번
// 서버는 흉내 낸다. 글은 모두 가상.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const P1 = 'a1000000-0000-4000-8000-000000006901', P2 = 'a1000000-0000-4000-8000-000000006902';
const post = (id, n) => ({ id, source_key: 'ws', kind: 'article', lang: 'ko', title: `가상 글 ${n}`, title_ko: null, url: `https://ws.or.kr/article/69${n}`, published_at: `2026-11-19T0${n}:00:00Z`, fetched_at: `2026-11-19T0${n}:10:00Z`, summary_ko: null, key_sentences: [], has_body: false, author: null });
const POSTS = [post(P1, 2), post(P2, 1)];
const DETAIL = { level: 'full', summary: '가상 저장 요약.', key_sentences: [], relevance: null, implications: { kptu: '가상 저장 시사점.', labor: '' }, related: [], generated_at: '2026-11-23T04:00:00Z', context_at: null };

// ai: 'ok' | 'fail' | 'hold'(gate를 열 때까지 답하지 않음). saved: 글 id → 저장본(내 자세히 표 한 줄).
async function server(page, { ai = 'ok', saved = {} } = {}) {
  const s = { ai, calls: [], savedReads: [], gate: null, open: null };
  s.gate = new Promise(r => { s.open = r; });
  await page.route(SB + '/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, method = req.method();
    const ok = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    if (p === '/functions/v1/outside-feed') return ok({ ok: true, sources: [{ key: 'ws', name: '노동자 연대', group: 'movement', lang: 'ko' }] });
    if (p === '/functions/v1/news-feed') return ok({ ok: true, sources: [], limits: {} });
    if (p === '/functions/v1/ai-assist') {
      const b = req.postDataJSON?.();
      if (b?.kind !== 'now_detail') return ok({ ok: true, ran: false, added: 0 });
      s.calls.push(b);
      if (s.ai === 'hold') await s.gate;
      if (s.ai === 'fail') return ok({ ok: false, error: 'ai_busy', message: 'AI 요청을 처리하지 못했어요.' }, 503);
      return ok({ ok: true, kind: 'now_detail', detail: saved[b.outside_post_id] || DETAIL, stale: false });
    }
    const table = p.startsWith('/rest/v1/') ? p.slice('/rest/v1/'.length) : '';
    if (table === 'app_outside_now_details') {
      s.savedReads.push(decodeURIComponent(u.search));
      const id = (u.searchParams.get('article_id') || '').replace(/^eq\./, '');
      return ok(saved[id] ? [saved[id]] : []);
    }
    if (table === 'app_outside_articles') {
      const id = (u.searchParams.get('id') || '').replace(/^eq\./, '');
      return ok(id ? POSTS.filter(x => x.id === id) : POSTS);
    }
    if (table === 'app_outside_article_bodies') return ok([{ state: 'ok', reason: null, rule: 'ws@1', blocks: [{ t: 'p', text: '가상 본문 문단.' }] }]);
    if (table === 'app_outside_reads' || table === 'app_news_reads') return method === 'POST' ? route.fulfill({ status: 201 }) : ok([]);
    if (table === 'app_outside_sources') return ok([{ source_key: 'ws', enabled: true, last_ok_at: '2026-11-23T00:07:00Z', last_error: null }]);
    if (table === 'app_outside_seen') return ok([{ seen_at: '2026-11-23T00:00:00Z' }]);
    if (table.startsWith('app_now_') || table.startsWith('app_news_') || table.startsWith('app_outside_') || table === 'app_notes') return method === 'POST' ? route.fulfill({ status: 201 }) : ok([]);
    return route.fallback();
  });
  return s;
}
const root = page => page.locator('#outsideRoot');
const nd = page => root(page).locator('[data-now-detail] .nd');
async function start(page, width, opts) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await openHome(page);
  const s = await server(page, opts);
  if (width <= 760) {
    await page.locator('#mobileMenuTab').click();
    await clickSheetSub(page, 'outside'); // NAV-파일·읽기합침: [읽기] 칸 → 읽을 거리
  } else await page.locator('#appView>.app-nav').locator('.nav-btn[data-menu-id="read"]').click(); // NAV-파일·읽기합침: [읽기] 칸 = 첫 하위 [읽을 거리](좁은 PC 칸에서는 하위 줄 [읽을 거리]가 칸 머리와 같은 곳이라 안 보임)
  await expect(page.locator('#outsideView')).toBeVisible();
  await pickNowGroup(page, 'movement');
  await expect(root(page).locator('[data-os-list] [data-nw-key]')).toHaveCount(2);
  return { errors, s };
}
const openPost = (page, id) => root(page).locator(`[data-os-list] [data-nw-key="outside:${id}"] .now-open`).click();
// 폰은 글 보기가 전체 화면이라 뒤로(목록), PC는 다른 글을 눌러 떠난다.
async function leave(page, width) {
  if (width <= 760) { await nd(page).locator('[data-nd-close]').click(); await expect(root(page).locator('[data-os-list]')).toBeVisible(); }
  else { await openPost(page, P2); await expect(nd(page).locator('.nd-title')).toHaveText('가상 글 1'); }
}

const calls = (s, id) => s.calls.filter(c => c.outside_post_id === id).length;
const chip = (page, p) => nd(page).locator(`[data-nd-parts] [data-nd-part="${p}"]`);

for (const width of [412, 1280]) {
  test(`A29 누를 때만 ${width}: 열 때 AI 0번 → [요약] 1번(요약만 펼침) → [시사점] 다시 안 부름 → 다시 열면 0번`, async ({ page }) => {
    test.setTimeout(60000);
    const { errors, s } = await start(page, width, { ai: 'hold' });
    await openPost(page, P1);
    const d = nd(page);
    await expect(d.locator('.nd-title')).toHaveText('가상 글 2');
    await expect(d.locator('[data-nd-prose]')).toContainText('가상 본문 문단.');
    // ① 열 때: 칩 둘(접힘), 요약·시사점 칸은 그리지 않음, 기다림 없음, AI 0번.
    await expect(chip(page, 'summary')).toHaveText('요약');
    await expect(chip(page, 'implications')).toHaveText('시사점');
    await expect(chip(page, 'summary')).toHaveAttribute('aria-expanded', 'false');
    await expect(chip(page, 'implications')).toHaveAttribute('aria-expanded', 'false');
    await expect(d.locator('[data-nd-summary]')).toBeHidden();
    await expect(d.locator('[data-nd-implications]')).toBeHidden();
    await expect(d.locator('.nd-wait')).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(calls(s, P1)).toBe(0);
    // 칩 높이는 공용 칩 기준값(--ds-chip-row-height 또는 --ds-compact-height-sm)과 같다.
    const h = await chip(page, 'summary').evaluate(el => [el.getBoundingClientRect().height, ...['--ds-chip-row-height', '--ds-compact-height-sm'].map(n => parseFloat(getComputedStyle(el).getPropertyValue(n)))]);
    expect(h.slice(1).some(v => Math.abs(v - h[0]) < 1)).toBe(true);
    // ② [요약] → 그 칸만 펼침 + 회색 칸, 요청 1번.
    await chip(page, 'summary').click();
    await expect(chip(page, 'summary')).toHaveAttribute('aria-expanded', 'true');
    await expect(d.locator('[data-nd-summary] [data-nd-wait]')).toHaveCount(1);
    await expect(d.locator('[data-nd-implications]')).toBeHidden();
    await expect.poll(() => calls(s, P1)).toBe(1);
    s.open();
    await expect(d.locator('[data-nd-summary] .nd-sum')).toHaveText('가상 저장 요약.');
    await expect(d.locator('[data-nd-implications]')).toBeHidden();
    await chip(page, 'implications').click();
    await expect(d.locator('[data-nd-implications] .nd-imp')).toContainText('가상 저장 시사점.');
    expect(calls(s, P1)).toBe(1);
    // 다시 누르면 접힌다(요청 없음).
    await chip(page, 'summary').click();
    await expect(d.locator('[data-nd-summary]')).toBeHidden();
    await expect(chip(page, 'summary')).toHaveAttribute('aria-expanded', 'false');
    // ③ 떠났다 다시 열면 접힌 채, 눌러도 다시 부르지 않음(이 탭 답).
    await leave(page, width);
    await openPost(page, P1);
    await expect(nd(page).locator('.nd-title')).toHaveText('가상 글 2');
    await expect(chip(page, 'summary')).toHaveAttribute('aria-expanded', 'false');
    await expect(nd(page).locator('[data-nd-summary]')).toBeHidden();
    await chip(page, 'summary').click();
    await expect(nd(page).locator('[data-nd-summary] .nd-sum')).toHaveText('가상 저장 요약.');
    await expect(nd(page).locator('.nd-wait')).toHaveCount(0);
    expect(calls(s, P1)).toBe(1);
    // 다른 글(P2)은 열었어도 부르지 않았다.
    expect(calls(s, P2)).toBe(0);
    expect(errors).toEqual([]);
  });

  test(`A29 저장본 ${width}: 서버 저장본이 있는 글은 열 때도 [시사점]을 눌러도 AI 0번, 누르면 바로 펼침`, async ({ page }) => {
    test.setTimeout(60000);
    const { errors, s } = await start(page, width, { ai: 'hold', saved: { [P1]: DETAIL } });
    await openPost(page, P1);
    const d = nd(page);
    await expect(d.locator('[data-nd-prose]')).toContainText('가상 본문 문단.');
    await expect.poll(() => s.savedReads.some(q => q.includes(`article_id=eq.${P1}`))).toBe(true);
    await expect(d.locator('[data-nd-implications]')).toBeHidden();
    await chip(page, 'implications').click();
    await expect(d.locator('[data-nd-implications] .nd-imp')).toContainText('가상 저장 시사점.');
    await expect(d.locator('[data-nd-summary]')).toBeHidden();
    await expect(d.locator('.nd-wait')).toHaveCount(0);
    await page.waitForTimeout(400);
    expect(calls(s, P1)).toBe(0);
    expect(errors).toEqual([]);
  });

  test(`A29 실패 ${width}: [시사점]만 펼쳐도 실패 줄 + [다시 만들기] → 누르면 다시 묻고 채운다`, async ({ page }) => {
    test.setTimeout(60000);
    const { errors, s } = await start(page, width, { ai: 'fail' });
    await openPost(page, P1);
    await expect(nd(page).locator('[data-nd-prose]')).toContainText('가상 본문 문단.');
    expect(calls(s, P1)).toBe(0);
    await chip(page, 'implications').click();
    const imp = nd(page).locator('[data-nd-implications]');
    const again = imp.getByRole('button', { name: '다시 만들기' });
    await expect(again).toBeVisible();
    expect(calls(s, P1)).toBe(1);
    s.ai = 'ok';
    await again.click();
    await expect(imp.locator('.nd-imp')).toContainText('가상 저장 시사점.');
    expect(calls(s, P1)).toBe(2);
    expect(errors.filter(e => !/503/.test(e))).toEqual([]);
  });
}

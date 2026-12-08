import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { pickNowGroup } from './helpers/now-tabs.mjs';
import { clickSheetSub } from './helpers/shell-navigation.mjs';
import { start as startNews, openNews } from './helpers/news-server.mjs';
// V91-TT3 READ-번역기본(이슈 #3806, 확정 동작): 한 번 번역한 글(서버에 body_ko가 저장된 글)은 다시 열 때 처음부터 번역본으로 보인다.
// - 원문을 먼저 그렸다가 번역으로 바꾸지 않는다(한 번에 최종 모양). 번역을 다시 요청하지 않는다(하루 번역 한도 안 씀).
// - 지구본([번역]) = 원문 ↔ 번역 바꾸기. 번역 안 한 글은 지금처럼 원문이 기본.
// - [번역]을 누른 직후 글 머리·목록 줄 제목도 한국어(서버가 저장한 title_ko)로 바뀐다. 번역 실패 안내는 잘리지 않고 다 보인다.
// 읽을 거리·저장한 글·추천은 모두 같은 글 보기(now-detail.js)라 여기서 사회운동 글·뉴스 기사 두 길로 지킨다. 서버는 흉내, 글은 모두 가상.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const EN = 'a3000000-0000-4000-8000-000000000001', EN2 = 'a3000000-0000-4000-8000-000000000002', EN3 = 'a3000000-0000-4000-8000-000000000003';
const post = (id, extra) => ({ id, source_key: 'jacobin', kind: 'article', lang: 'en', title: 'A fake strike wave ' + id.slice(-1), title_ko: '가상 파업 ' + id.slice(-1), url: 'https://jacobin.com/2026/12/fake-' + id.slice(-1), published_at: '2026-12-06T00:35:00Z', fetched_at: '2026-12-06T00:40:00Z', summary_ko: '가상 요약.', key_sentences: [], has_body: false, author: null, body_ko: null, ...extra });
const BLOCKS = [{ t: 'p', text: 'First fake paragraph.' }, { t: 'img', src: 'https://img.example.org/o.jpg', cap: 'Fake caption', alt: null }, { t: 'h', text: 'Fake heading' }, { t: 'quote', text: 'Fake quote.' }, { t: 'p', text: 'Second fake paragraph.' }];
const KO_TEXT = '가짜 첫 문단.\n가짜 소제목\n가짜 인용.\n가짜 둘째 문단.';
const DETAIL = { level: 'full', summary: '가상 상세 요약.', key_sentences: [], relevance: null, implications: { kptu: '가상 시사점.', labor: '' }, related: [], generated_at: '2026-12-06T01:00:00Z', context_at: null };
const SOURCES = [{ key: 'jacobin', name: 'Jacobin', group: 'foreign', lang: 'en' }];

async function outsideServer(page) {
  const s = { translate: [] };
  const POSTS = [
    post(EN, { body_ko: KO_TEXT }), // 이미 번역해 저장된 글
    post(EN2, { title: 'An untranslated fake title', title_ko: null }), // 번역한 적 없는 글(제목도 영어)
    post(EN3, { title: 'Another fake title', title_ko: null }), // 번역하면 하루 한도에 걸리는 글
  ];
  s.posts = POSTS;
  await page.route('https://img.example.org/**', route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>' }));
  await page.route(SB + '/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname, method = req.method();
    const ok = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const body = req.postDataJSON?.() ?? null;
    if (p === '/functions/v1/outside-feed') {
      if (u.searchParams.get('action') === 'translate') {
        s.translate.push(body);
        if (body.id === EN3) return ok({ ok: false, error: 'DAILY_LIMIT' }, 429);
        const it = POSTS.find(x => x.id === body.id);
        if (it.body_ko) return ok({ ok: true, status: 'stored' });
        it.body_ko = KO_TEXT;
        it.title_ko ||= '가상 번역 제목 ' + it.id.slice(-1);
        return ok({ ok: true, status: 'translated', engine: 'google' });
      }
      return ok({ ok: true, sources: SOURCES });
    }
    if (p === '/functions/v1/news-feed') return ok({ ok: true, sources: [], limits: {} });
    if (p === '/functions/v1/ai-assist') return body?.kind === 'now_detail' ? ok({ ok: true, kind: 'now_detail', detail: DETAIL, stale: false }) : ok({ ok: true, ran: false, added: 0 });
    const table = p.startsWith('/rest/v1/') ? p.slice('/rest/v1/'.length) : '';
    if (table === 'app_outside_articles') { const id = (u.searchParams.get('id') || '').replace(/^eq\./, ''); return ok(id ? POSTS.filter(x => x.id === id) : POSTS); }
    if (table === 'app_outside_article_bodies') return ok([{ state: 'ok', reason: null, blocks: BLOCKS }]);
    if (table === 'app_outside_reads') return method === 'POST' ? route.fulfill({ status: 201 }) : ok([]);
    if (table === 'app_outside_sources') return ok(SOURCES.map(x => ({ source_key: x.key, enabled: true, last_ok_at: '2026-12-05T09:07:00Z', last_error: null })));
    if (table === 'app_outside_seen') return ok([{ seen_at: '2026-12-06T00:00:00Z' }]);
    if (table === 'app_now_signals') return method === 'POST' ? route.fulfill({ status: 201 }) : ok([]);
    if (table.startsWith('app_now_') || table.startsWith('app_news_') || table.startsWith('app_outside_') || table === 'app_notes') return ok([]);
    return route.fallback();
  });
  return s;
}
async function startOutside(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await openHome(page);
  const s = await outsideServer(page);
  if (width <= 760) {
    await page.locator('#mobileMenuTab').click();
    await clickSheetSub(page, 'outside');
  } else await page.locator('#appView>.app-nav').locator('.nav-btn[data-menu-id="read"]').click();
  await expect(page.locator('#outsideView')).toBeVisible();
  await pickNowGroup(page, 'movement');
  await page.locator('#outsideRoot [data-os-list] details[data-os-intl] > summary').click();
  await expect(page.locator('#outsideRoot [data-os-list] [data-nw-key]')).toHaveCount(3);
  return { errors, s };
}
const root = page => page.locator('#outsideRoot');
const nd = page => root(page).locator('[data-now-detail] .nd');
const openOutside = (page, id) => root(page).locator(`[data-os-list] [data-nw-key="outside:${id}"] .now-open`).click();
// 글 보기 칸에 '원문 글자'가 한 번이라도 그려졌는지 기록한다(원문을 먼저 그렸다가 번역으로 바꾸는 깜박임 검사).
const watchOriginal = (page, text) => page.evaluate(t => {
  window.__sawOriginal = false;
  const look = () => { for (const el of document.querySelectorAll('[data-nd-prose]')) if (el.textContent.includes(t)) window.__sawOriginal = true; };
  new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
}, text);

for (const width of [412, 1280]) {
  test(`사회운동 영어 소식 ${width}: 번역해 둔 글은 열자마자 번역본(원문 안 그림·번역 다시 요청 없음) · 지구본으로 원문 · 번역 안 한 글은 원문 기본`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, s } = await startOutside(page, width);
    await watchOriginal(page, 'First fake paragraph.');
    await openOutside(page, EN);
    const d = nd(page);
    await expect(d.locator('[data-nd-translated] p').first()).toHaveText('가짜 첫 문단.');
    await expect(d.locator('[data-nd-translate]')).toHaveAttribute('aria-pressed', 'true');
    await expect(d.locator('[data-nd-translate]')).toHaveAttribute('aria-label', '원문으로 보기');
    await expect(d.locator('.nd-ob-src')).toHaveText('한국어 번역');
    const shape = await d.locator('[data-nd-prose]').evaluate(el => [...el.children].map(c => c.tagName.toLowerCase() + ':' + (c.matches('figure') ? c.querySelector('figcaption')?.textContent : c.textContent)));
    expect(shape).toEqual(['p:가짜 첫 문단.', 'figure:Fake caption', 'h4:가짜 소제목', 'blockquote:가짜 인용.', 'p:가짜 둘째 문단.']);
    expect(await page.evaluate(() => window.__sawOriginal)).toBe(false); // 원문을 먼저 그리지 않음
    expect(s.translate).toHaveLength(0); // 번역을 다시 요청하지 않음

    // 지구본 = 원문 ↔ 번역(서버 번역 요청 없음).
    await d.locator('[data-nd-translate]').click();
    await expect(d.locator('[data-nd-translated]')).toHaveCount(0);
    await expect(d.locator('[data-nd-prose] p').first()).toHaveText('First fake paragraph.');
    await expect(d.locator('[data-nd-translate]')).toHaveAttribute('aria-pressed', 'false');
    await d.locator('[data-nd-translate]').click();
    await expect(d.locator('[data-nd-translated] p').first()).toHaveText('가짜 첫 문단.');
    expect(s.translate).toHaveLength(0);

    // 다른 글을 열었다가 다시 열어도 처음부터 번역본(원문으로 바꿔 봤던 것은 이 글을 다시 열 때 번역으로 돌아옴).
    await d.locator('[data-nd-translate]').click(); // 원문으로 둔 채 떠난다
    if (width <= 760) await page.goBack();
    await openOutside(page, EN2);
    await expect(nd(page).locator('.nd-title')).toHaveText('An untranslated fake title');
    await expect(nd(page).locator('[data-nd-prose] p').first()).toHaveText('First fake paragraph.'); // 번역 안 한 글은 원문이 기본
    await expect(nd(page).locator('[data-nd-translate]')).toHaveAttribute('aria-pressed', 'false');
    expect(s.translate).toHaveLength(0);
    if (width <= 760) await page.goBack();
    await openOutside(page, EN);
    await expect(nd(page).locator('[data-nd-translated] p').first()).toHaveText('가짜 첫 문단.');
    expect(s.translate).toHaveLength(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });

  test(`사회운동 영어 소식 ${width}: [번역]을 누르면 글 머리·목록 줄 제목도 한국어로`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, s } = await startOutside(page, width);
    const row = root(page).locator(`[data-os-list] [data-nw-key="outside:${EN2}"]`);
    await expect(row).toContainText('An untranslated fake title');
    await openOutside(page, EN2);
    const d = nd(page);
    await expect(d.locator('.nd-title')).toHaveText('An untranslated fake title');
    await d.locator('[data-nd-translate]').click();
    await expect(d.locator('[data-nd-translated]')).toHaveCount(1);
    expect(s.translate).toHaveLength(1);
    await expect(d.locator('.nd-title')).toHaveText('가상 번역 제목 2');
    await expect(d.locator('.nd-orig')).toHaveText('An untranslated fake title'); // 원래 제목은 작게
    await expect(d.locator('[data-nd-translate]')).toHaveAttribute('aria-pressed', 'true'); // 머리가 다시 그려져도 번역 보기 그대로
    if (width <= 760) await page.goBack();
    await expect(row).toContainText('가상 번역 제목 2');
    await expect(row).not.toContainText('An untranslated fake title');
    expect(errors).toEqual([]);
  });
}

for (const width of [412, 884, 1024, 1280]) {
  test(`사회운동 영어 소식 ${width}: 번역 실패 안내가 잘리지 않고 다 보임`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors } = await startOutside(page, width);
    await openOutside(page, EN3);
    const d = nd(page);
    await d.locator('[data-nd-translate]').click();
    const note = d.locator('[data-nd-tr-note]');
    await expect(note).toHaveText('오늘 번역을 다 씀 · 내일 다시');
    // 한 줄이 잘리면(글줄임) scrollWidth가 clientWidth보다 크다. 줄바꿈이어도 가로로는 넘치지 않는다.
    expect(await note.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    const box = await note.boundingBox(), wrap = await d.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(wrap.x - 1);
    expect(box.x + box.width).toBeLessThanOrEqual(wrap.x + wrap.width + 1);
    await expect(d.locator('[data-nd-prose] p').first()).toHaveText('First fake paragraph.'); // 원문 그대로
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

// ---- 뉴스 기사(news-feed) ----
const T1 = 'd3000000-0000-4000-8000-000000000001', T2 = 'd3000000-0000-4000-8000-000000000002';
const row = (id, extra) => ({ id, lane: 'channel', url: 'https://example.org/' + id.slice(-1), title: 'A fake story ' + id.slice(-1), lang: 'en', publisher: 'Fake Wire', source_key: null, keywords: [], published_at: '2026-10-06T00:40:00Z', scrapped_at: '2026-10-06T00:41:00Z', created_at: '2026-10-06T00:42:00Z', state: 'ok', summary: 'One fake line.', body_kind: 'full', title_ko: null, translated_at: null, starred_at: null, folder_id: null, _body: 'First fake paragraph.\nFake heading\nFake quote.\nSecond fake paragraph.', ...extra });
const NEWS_BLOCKS = BLOCKS;
async function newsExtra(page, server) {
  const s = { translate: [] };
  await page.route('https://img.example.org/**', route => route.fulfill({ status: 200, contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="3"/>' }));
  await page.route(SB + '/**', async route => {
    const req = route.request(), u = new URL(req.url()), p = u.pathname;
    const ok = (data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
    const body = req.postDataJSON?.() ?? null;
    if (p === '/rest/v1/app_news_article_bodies') return ok([{ state: 'ok', reason: null, blocks: NEWS_BLOCKS }]);
    if (p === '/functions/v1/ai-assist' && body?.kind === 'now_detail') return ok({ ok: true, kind: 'now_detail', detail: DETAIL, stale: false });
    if (p === '/functions/v1/news-feed' && u.searchParams.get('action') === 'translate') {
      s.translate.push(body);
      const it = server.items.find(i => i.id === body.id);
      it._body_ko = KO_TEXT; it.title_ko ||= '가짜 번역 제목';
      return ok({ ok: true, status: 'translated' });
    }
    return route.fallback();
  });
  return s;
}
for (const width of [412, 1440]) {
  test(`News 글 보기 ${width}: 번역해 둔 기사는 열자마자 번역본 · 지구본으로 원문 · 번역한 뒤 머리·목록 제목도 한국어`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, server } = await startNews(page, width);
    server.items.unshift(row(T1, { _body_ko: KO_TEXT, title_ko: '가짜 외국 기사 1' }), row(T2, { published_at: '2026-10-06T00:35:00Z', publisher: 'Other Wire' }));
    const s = await newsExtra(page, server);
    await openNews(page, width);
    await watchOriginal(page, 'First fake paragraph.');
    const item = id => page.locator(`#newsRoot [data-nc-item="${id}"]`);
    const d = page.locator('#nowDetail .nd');
    await item(T1).locator('.now-open').click();
    await expect(d.locator('[data-nd-translated] p').first()).toHaveText('가짜 첫 문단.');
    await expect(d.locator('[data-nd-translate]')).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.__sawOriginal)).toBe(false);
    expect(s.translate).toHaveLength(0);
    await d.locator('[data-nd-translate]').click();
    await expect(d.locator('[data-nd-prose] p').first()).toHaveText('First fake paragraph.');
    await d.locator('[data-nd-translate]').click();
    await expect(d.locator('[data-nd-translated] p').first()).toHaveText('가짜 첫 문단.');
    expect(s.translate).toHaveLength(0);

    // 번역 안 한 기사: 원문 기본 · [번역] 뒤 제목도 한국어.
    if (width <= 760) await page.goBack();
    await item(T2).locator('.now-open').click();
    await expect(d.locator('[data-nd-prose] p').first()).toHaveText('First fake paragraph.');
    await expect(d.locator('[data-nd-translate]')).toHaveAttribute('aria-pressed', 'false');
    await expect(d.locator('.nd-title')).toHaveText('A fake story 2');
    await d.locator('[data-nd-translate]').click();
    await expect(d.locator('[data-nd-translated]')).toHaveCount(1);
    await expect(d.locator('.nd-title')).toHaveText('가짜 번역 제목');
    if (width <= 760) await page.goBack();
    await expect(item(T2)).toContainText('가짜 번역 제목');
    // 번역한 기사는 다시 열면 처음부터 번역본.
    await item(T2).locator('.now-open').click();
    await expect(d.locator('[data-nd-translated] p').first()).toHaveText('가짜 첫 문단.');
    expect(s.translate).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}

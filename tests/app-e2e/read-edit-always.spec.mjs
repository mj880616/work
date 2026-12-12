import { test, expect } from '@playwright/test';
import { start, openNews } from './helpers/news-server.mjs';
import { openParts } from './helpers/now-detail-parts.mjs';
// READ-수정늘있음(사용자 요청 2026-11-28 "어떤 건 수정이 있고 어떤 건 없어 … 통일해야 하고, 나는 원문 수정이 가능한 걸 선호해.
// 원문을 못 가져왔을 경우 내가 직접 복붙해서 원문을 넣고 저장하기 위한 목적"): 폰 412·PC 1280.
// - 글 보기 원문 칸 ⋯ 메뉴는 어느 길로 열어도(읽을 거리 [언론] 목록 · 홈 '읽을 만한 글' 줄 = journal.js openRead와 같은 부르기) 같은 규칙 한 곳(now-detail.js).
//   항목·순서 [모두 선택][복사][공유][원문 다시 가져오기][수정]. [모두 선택]만 고를 본문이 있을 때(본문 없는 글은 없음 — 통일 예외).
// - 본문이 없는 글(지난 기사라 비운 본문 trim@1)에도 [수정] → 빈 칸에 붙여 넣고 [저장] → 내 직접 수정본(app_feed_body_edits) → 새로 고쳐도 원문 · 요약을 다시 물어 만들어짐.
// - 본문 없는 글의 요약 칸은 끝나지 않는 회색 칸이 아니라 '본문이 없어 요약하지 않아요 · [수정]으로 원문 넣기' 한 줄.
// 서버는 흉내, 기사·주소는 모두 가짜(example.org).
const NOW_DETAIL = { ok: true, kind: 'now_detail', detail: { level: 'full', summary: '붙여 넣은 본문으로 만든 가짜 요약.', key_sentences: [], relevance: null, implications: null, related: [], generated_at: '2026-11-28T13:00:00Z', context_at: null }, stale: false };
const detail = page => page.locator('#outsideRoot [data-now-detail] .nd');
const row = (page, id) => page.locator(`#newsRoot [data-nc-item="${id}"]`);
const base = { lane: 'media', lang: 'ko', publisher: '가짜일보', source_key: 'news-fake-b', keywords: [], scrapped_at: null, state: 'ok', summary: '가짜 소개.', body_kind: 'full',
  title_ko: null, translated_at: null, starred_at: null, folder_id: null, author: null, manual_at: null };
const FRESH = { ...base, id: 'x1', url: 'https://www.example.org/x1', title: '가짜 오늘 기사', published_at: '2026-11-28T02:04:00Z', created_at: '2026-11-28T02:10:00Z', _body: '가짜 본문.' };
const OLD = { ...base, id: 'x2', url: 'https://www.example.org/x2', title: '가짜 지난 기사', published_at: '2026-11-25T02:04:00Z', created_at: '2026-11-25T02:10:00Z', _body: null, body_kind: null };
const BLOCKS = [{ t: 'p', text: '가짜 오늘 기사 첫 문단이다.' }, { t: 'p', text: '가짜 오늘 기사 둘째 문단이다.' }];
const PASTE = '원래 사이트에서 복사한 가짜 본문 첫 문단이다.\n\n원래 사이트에서 복사한 가짜 본문 둘째 문단이다.';

async function setup(page, width) {
  const { errors, server } = await start(page, width);
  server.items.unshift({ ...OLD }, { ...FRESH });
  const store = { edits: new Map(), posts: [], asks: [] };
  const json = (route, data, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(data) });
  const artOf = u => (u.searchParams.get('article_id') || u.searchParams.get('news_article_id') || '').replace(/^eq\./, '');
  await page.route('**/rest/v1/app_news_article_bodies*', route => {
    const id = artOf(new URL(route.request().url()));
    return json(route, id === 'x2' ? [{ state: 'failed', reason: 'no_body', rule: 'trim@1', blocks: [] }] : [{ state: 'ok', reason: null, rule: 'open@1', blocks: BLOCKS }]);
  });
  await page.route('**/rest/v1/app_feed_body_edits*', route => {
    const req = route.request(), u = new URL(req.url()), m = req.method(), art = artOf(u);
    if (m === 'GET') return json(route, store.edits.has(art) ? [store.edits.get(art)] : []);
    if (m === 'PATCH') { if (!store.edits.has(art)) return json(route, []); Object.assign(store.edits.get(art), req.postDataJSON()); return json(route, [store.edits.get(art)]); }
    if (m === 'POST') { const b = req.postDataJSON(); store.posts.push(b); const r = { blocks: b.blocks, edited_at: b.edited_at }; store.edits.set(b.news_article_id, r); return json(route, [r], 201); }
    return route.fallback();
  });
  // 요약 서버 흉내: 본문 없는 글은 내 직접 수정본이 없으면 422 no_material(서버 itemHasMaterial·withOwnEdit와 같은 판단), 있으면 요약.
  await page.route('**/functions/v1/ai-assist', route => {
    const b = route.request().postDataJSON();
    if (b?.kind !== 'now_detail') return route.fallback();
    store.asks.push(b.news_item_id);
    if (b.news_item_id === 'x2' && !store.edits.has('x2')) return json(route, { error: 'no_material', message: 'AI 요청을 처리하지 못했어요.' }, 422);
    return json(route, NOW_DETAIL);
  });
  return { errors, server, store };
}
const menuItems = async page => {
  await detail(page).locator('[data-nd-ob-more]').click();
  const m = page.locator('#ndObMenu');
  await expect(m).toBeVisible();
  const names = await m.locator('[data-nd-menu]').evaluateAll(bs => bs.map(b => b.dataset.ndMenu));
  await page.keyboard.press('Escape');
  await expect(m).toBeHidden();
  return names;
};
// 항목·순서가 같은지 본다([공유]는 주소가 http·https인 글, [저장]은 늘 — S71-69·S73-138).
const ORDER = ['select', 'copy', 'save', 'share', 'refetch', 'edit']; // S73-138: [저장]은 [복사] 다음·[공유] 앞
const ordered = names => names.every((n, i) => i === 0 || ORDER.indexOf(names[i - 1]) < ORDER.indexOf(n));
const openFromList = async (page, width, id) => {
  await openNews(page, width);
  await expect(row(page, id)).toBeVisible();
  await row(page, id).locator(`[data-nc-open="${id}"]`).click();
  await expect(detail(page)).toHaveAttribute('data-nd', `news:${id}`);
};
// 홈 '읽을 만한 글' 줄 누르기와 같은 부르기(journal.js openRead: news-request requestNewsOpen → source-open openOnScreen('outside')).
const openFromHome = async (page, id) => {
  await page.evaluate(async id => {
    const [req, src] = await Promise.all([import(new URL('news-request.mjs', document.baseURI).href), import(new URL('source-open.js', document.baseURI).href)]);
    if (req.requestNewsOpen({ type: 'news', id })) await src.openOnScreen('outside');
  }, id);
  await expect(detail(page)).toHaveAttribute('data-nd', `news:${id}`);
};

for (const width of [412, 1280]) {
  test(`${width}: 같은 지난 글을 홈 줄·읽을 거리 목록 어느 길로 열어도 ⋯ 항목이 같고 [수정]이 있다 · 본문 있는 글도 같은 순서`, async ({ page, browser }) => {
    test.setTimeout(120000);
    // 길 ①: 읽을 거리 [언론] 목록
    const { errors } = await setup(page, width);
    await openFromList(page, width, 'x2');
    await expect(detail(page).locator('[data-nd-why]')).toContainText('지난 기사라 본문은 저장하지 않아요');
    const fromList = await menuItems(page);
    expect(fromList).toContain('edit');
    expect(fromList).toContain('refetch');
    expect(fromList).not.toContain('select'); // 고를 본문이 없으면 [모두 선택]은 없다(통일 예외)
    expect(ordered(fromList)).toBe(true);
    if (width <= 760) await page.goBack(); // 폰: 글 보기는 전체 화면 — 뒤로 한 번 = 목록
    await expect(row(page, 'x1')).toBeVisible();
    await row(page, 'x1').locator('[data-nc-open="x1"]').click();
    await expect(detail(page)).toHaveAttribute('data-nd', 'news:x1');
    await expect(detail(page).locator('[data-nd-prose] p')).toHaveCount(BLOCKS.length);
    const freshList = await menuItems(page);
    expect(freshList).toEqual(['select', ...fromList]); // 본문 있는 글: [모두 선택] 맨 앞 + 같은 순서, [수정] 그대로
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    // 길 ②: 홈 '읽을 만한 글' 줄(새 창 — 이 탭 메모리 없이 홈에서 바로)
    for (const id of ['x2', 'x1']) {
      const ctx = await browser.newContext();
      const home = await ctx.newPage();
      const h = await setup(home, width);
      await openFromHome(home, id);
      if (id === 'x1') await expect(detail(home).locator('[data-nd-prose] p')).toHaveCount(BLOCKS.length);
      else await expect(detail(home).locator('[data-nd-why]')).toContainText('지난 기사라 본문은 저장하지 않아요');
      expect(await menuItems(home)).toEqual(id === 'x2' ? fromList : freshList);
      expect(h.errors).toEqual([]);
      await ctx.close();
    }
  });

  test(`${width}: 본문 없는 글 — 요약 칸은 한 줄 · [수정]에 붙여 넣고 저장 → 새로 고쳐도 원문 · 그 본문으로 요약`, async ({ page }) => {
    test.setTimeout(90000);
    const { errors, store } = await setup(page, width);
    await openFromList(page, width, 'x2');
    const nd = detail(page);
    // 끝나지 않는 회색 칸이 아니라 한 줄 + [수정]
    const sum = nd.locator('[data-nd-summary]');
    // A29: 요약 칩을 눌러야 묻고(재료 없음 422), 그제야 칩 줄이 사라지고 한 줄이 보인다.
    await openParts(nd, 'summary');
    await expect(sum.locator('[data-nd-no-body-sum]')).toHaveText('본문이 없어 요약하지 않아요 · 수정으로 원문 넣기');
    await expect(sum.locator('[data-nd-wait]')).toHaveCount(0);
    await expect(nd.locator('[data-nd-implications]')).toBeHidden();
    // 요약 칸 [수정] = 원문 칸 ⋯ [수정]과 같은 칸(빈 칸, 붙여 넣기 안내)
    await sum.locator('[data-nd-sum-edit]').click();
    const form = nd.locator('[data-nd-edit-form]');
    const ed = form.getByRole('textbox', { name: '원문 전체' });
    await expect(ed).toBeVisible();
    await expect(form.getByText('원래 사이트에서 본문을 복사해 붙여 넣고 저장하면 이 글의 원문이 돼요')).toBeVisible();
    await expect(ed).toHaveText('');
    // 빈 채로 저장하면 한 줄 안내(서버에 쓰지 않음)
    await form.getByRole('button', { name: '저장' }).click();
    await expect(form.locator('[data-nd-edit-note]')).toHaveText('본문을 붙여 넣어 주세요');
    expect(store.posts).toEqual([]);
    // 붙여 넣기(클립보드 붙여 넣기와 같은 길 — 편집기 paste 이벤트)
    await ed.click();
    await ed.evaluate((el, text) => { const dt = new DataTransfer(); dt.setData('text/plain', text); el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, PASTE);
    await form.getByRole('button', { name: '저장' }).click();
    const want = PASTE.split('\n\n');
    await expect(nd.locator('[data-nd-prose] p')).toHaveText(want);
    await expect(nd.locator('[data-nd-edited]')).toHaveText('직접 수정');
    expect(store.posts[0].news_article_id).toBe('x2');
    expect(store.posts[0].blocks).toEqual(want.map(text => ({ t: 'p', text })));
    // 저장 뒤 요약을 다시 물어 그 본문으로 만들어진 요약(A29: 요약 칸을 펼쳐 둔 채 저장했으므로 다시 묻는다 — 칩 누름 1번 + 저장 뒤 1번)
    await openParts(nd, 'summary');
    await expect(sum.locator('.nd-sum')).toHaveText(NOW_DETAIL.detail.summary);
    expect(store.asks.filter(x => x === 'x2').length).toBeGreaterThanOrEqual(2);
    // 새로 고쳐도 내 원문 · 요약 · ⋯ [수정](이제 고칠 본문이 있어 [모두 선택]도)
    await page.reload();
    await openFromList(page, width, 'x2');
    await expect(detail(page).locator('[data-nd-prose] p')).toHaveText(want);
    await openParts(detail(page), 'summary'); // A29: 다시 불러오면 칸이 접혀 있다
    await expect(detail(page).locator('[data-nd-summary] .nd-sum')).toHaveText(NOW_DETAIL.detail.summary);
    const items = await menuItems(page);
    expect(items[0]).toBe('select');
    expect(items).toContain('edit');
    expect(errors).toEqual([]);
  });
}

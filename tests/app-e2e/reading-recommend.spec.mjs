import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { clickSheetSub } from './helpers/shell-navigation.mjs';
import { noticeText } from './helpers/small-notice.mjs';
// READ-추천 ③(설계 docs/design/reading-recommend.md 3·10절, 승인 시안 docs/design/mockups/reading-recommend.html): '읽기 › 추천' 화면(?view=recs).
// 가짜 서버만 쓴다(글·매체·키워드 모두 합성). 서버 고르기(ai-assist read_recs)가 준 그날 묶음을 그리고, 평가·하루 개수·날짜·키워드 접힘을 확인한다.
// 시계: 2026-10-06 10:00 KST(openHome 기본). 실제 앱 CSS·실제 화면 코드로 돈다(화면 코드를 흉내 내지 않음).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const TODAY = '2026-10-06', YESTERDAY = '2026-10-05';
const uid = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ART = n => ({ id: uid(n), lane: 'media', url: `https://news.example.test/${n}`, title: `가상 기사 ${n}`, lang: 'ko', publisher: '가상신문', source_key: 'news-hani', published_at: '2026-10-06T00:10:00Z', scrapped_at: '2026-10-06T00:20:00Z', created_at: '2026-10-06T00:20:00Z', state: 'ready', title_ko: null, origin: 'rss', app_news_marks: [], app_reading_items: [] });
const REC = (n, why) => ({ type: 'news', id: uid(n), score: 20 - n, why });
const BUNDLE_TODAY = Array.from({ length: 12 }, (_, i) => REC(i + 1, i % 2 ? '노동 · 좋아한 매체' : '플랫폼 · 관심 주제'));
const BUNDLE_YESTERDAY = [REC(21, '어제 · 관심 주제'), REC(22, '어제 · 좋아한 매체')];

// 서버 흉내 한 벌: 묶음(날짜별)·평가(저장 표)·키워드. calls에 부른 것을 쌓는다.
async function recsServer(page, { hold = null, fail = false, learn = null } = {}) {
  const store = { asks: [], ratings: new Map(), rateCalls: [], interestReads: 0, learns: [], candidate: false };
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/ai-assist', async r => {
    let body = null; try { body = r.request().postDataJSON(); } catch { body = null; }
    if (body?.kind === 'now_interests') { // READ-추천 ④: 관심 키워드 후보 만들기(서버가 만들 때인지 정함)
      store.learns.push(body);
      if (learn === 'fail') return r.fulfill({ status: 502, json: { ok: false, error: 'ai_failed' } });
      if (learn === 'added') store.candidate = true;
      return r.fulfill({ json: { ok: true, kind: 'now_interests', ran: learn === 'added', added: learn === 'added' ? 1 : 0 } });
    }
    if (body?.kind !== 'read_recs') return r.fallback();
    store.asks.push(body);
    if (hold) await hold.promise;
    if (fail) return r.fulfill({ status: 500, json: { ok: false, error: 'internal_error' } });
    const recs = body.day === TODAY ? BUNDLE_TODAY : body.day === YESTERDAY ? BUNDLE_YESTERDAY : [];
    return r.fulfill({ json: { ok: true, kind: 'read_recs', day: body.day, size: 15, recs, recs_at: `${body.day}T00:00:00Z` } });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_home_day_picks', r => r.fulfill({ json: [{ day: TODAY }, { day: YESTERDAY }] }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_news_articles', r => {
    const ids = (new URL(r.request().url()).searchParams.get('id') || '').replace(/^in\.\(|\)$/g, '').split(',');
    const all = [...Array.from({ length: 12 }, (_, i) => ART(i + 1)), ART(21), ART(22)];
    return r.fulfill({ json: all.filter(a => ids.includes(a.id)) });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_news_article_of', r => r.fulfill({ json: [] }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_news_reads', r => r.fulfill({ json: [] }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_now_interests', r => {
    store.interestReads++;
    const rows = [{ id: uid(900), workspace_id: 'w', topic: '가상주제', state: 'confirmed', origin: 'user', place: 'read', side: 'like', created_at: '2026-10-01T00:00:00Z' }];
    if (store.candidate) rows.push({ id: uid(901), workspace_id: 'w', topic: '가상후보', state: 'candidate', origin: 'ai', reason: '의견에서', place: 'read', side: 'like', created_at: '2026-10-06T00:00:00Z' });
    return r.fulfill({ json: rows });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_read_ratings', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, method = req.method();
    store.rateCalls.push(method);
    if (method === 'GET') return r.fulfill({ json: [...store.ratings.values()].map(x => ({ ...x })) });
    if (method === 'DELETE') { store.ratings.delete((q.get('news_article_id') || '').replace(/^eq\./, '')); return r.fulfill({ status: 204 }); }
    const b = req.postDataJSON();
    expect(Object.keys(b).sort()).toEqual(['news_article_id', 'rating', 'workspace_id']);
    store.ratings.set(b.news_article_id, { news_article_id: b.news_article_id, outside_article_id: null, rating: b.rating });
    return r.fulfill({ status: 201, body: '' });
  });
  return store;
}
async function boot(page, width, opts = {}) {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.setViewportSize({ width, height: 900 });
  const prefs = await installViewPrefsServer(page, null);
  let store;
  await openHome(page, { beforeLoad: async () => { store = await recsServer(page, opts); } });
  return { errors, store, prefs };
}
async function openRecs(page, width) {
  if (width <= 760) {
    await page.locator('#mobileMenuTab').click();
    await clickSheetSub(page, 'recs');
  } else await page.locator('#appView>.app-nav').getByRole('link', { name: '추천', exact: true }).click();
  await expect(page.locator('#recsView')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('recs');
}
const rows = page => page.locator('#recsRoot [data-rc-row]');
const noWideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('추천 PC 1280: 읽기 아래 [추천]에서 열고, 열 때 한 번에 그린다(빈 자리 → 12줄), 서버에는 날짜만 보낸다', async ({ page }) => {
  const hold = {}; hold.promise = new Promise(res => { hold.release = res; });
  const f = await boot(page, 1280, { hold });
  await openRecs(page, 1280);
  // 서버 답이 오기 전: 줄은 하나도 없고 기다림 자리만(0 → 일부 → 전부로 늘어나는 모양이 없다).
  await expect(page.locator('#recsRoot kptu-wait')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  hold.release();
  await expect(rows(page)).toHaveCount(12);
  await expect(page.locator('#recsRoot kptu-wait')).toHaveCount(0);
  expect(f.store.asks).toEqual([{ kind: 'read_recs', day: TODAY }]);
  await expect(rows(page).first().locator('.rc-open')).toHaveText('가상 기사 1');
  await expect(rows(page).first().locator('[data-rc-why]')).toHaveText('플랫폼 · 관심 주제');
  await expect(page.locator('#recsRoot [data-rc-count]')).toHaveText('12개');
  await expect(page.locator('#recsRoot [data-rc-day]')).toHaveValue(TODAY);
  expect(await noWideScroll(page)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('추천 폰 412: 읽기 하위 탭에서 열고, 평가 단추는 누르는 범위 44px, 옆으로 넘치지 않음', async ({ page }) => {
  const f = await boot(page, 412);
  await openRecs(page, 412);
  await expect(rows(page)).toHaveCount(12);
  const box = await rows(page).first().locator('[data-rc-rate="like"]').boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44); expect(box.height).toBeGreaterThanOrEqual(44);
  expect(await noWideScroll(page)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('추천: 좋아요·별로예요는 서버에 저장되고 새로고침 뒤에도 눌린 채, 다시 누르면 취소, 별로예요는 맨 아래로', async ({ page }) => {
  const f = await boot(page, 1280);
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  const like = n => rows(page).nth(n).locator('[data-rc-rate="like"]');
  const dislike = n => rows(page).nth(n).locator('[data-rc-rate="dislike"]');
  await like(0).click();
  await expect(like(0)).toHaveAttribute('aria-pressed', 'true');
  expect(f.store.ratings.get(uid(1)).rating).toBe(1);
  expect(await noticeText(page)).toContain('좋아요');
  await dislike(1).click();
  await expect(rows(page).last().locator('.rc-open')).toHaveText('가상 기사 2'); // 별로예요 → 맨 아래, 지우지 않음
  await expect(rows(page).last()).toHaveClass(/is-down/);
  await expect(rows(page)).toHaveCount(12);
  expect(f.store.ratings.get(uid(2)).rating).toBe(-1);
  // 새로고침 뒤: 서버에서 다시 읽어 같은 상태.
  await page.reload();
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  await expect(rows(page).first().locator('[data-rc-rate="like"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).last().locator('.rc-open')).toHaveText('가상 기사 2');
  // 같은 단추를 다시 누르면 취소(서버 줄도 지워짐), 별로예요를 취소하면 제자리로.
  await rows(page).first().locator('[data-rc-rate="like"]').click();
  await expect(rows(page).first().locator('[data-rc-rate="like"]')).toHaveAttribute('aria-pressed', 'false');
  expect(f.store.ratings.has(uid(1))).toBe(false);
  await rows(page).last().locator('[data-rc-rate="dislike"]').click();
  await expect(rows(page).nth(1).locator('.rc-open')).toHaveText('가상 기사 2');
  expect(f.store.ratings.size).toBe(0);
  expect(f.errors).toEqual([]);
});

test('추천: 하루 개수는 서버(view_prefs rec_size)에 저장되고 줄 수가 그만큼, 묶음보다 크면 내일부터라고 알린다', async ({ page }) => {
  const f = await boot(page, 1280);
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  await page.locator('#recsRoot [data-rc-size]').selectOption('10');
  await expect(rows(page)).toHaveCount(10);
  await expect.poll(() => f.prefs.value?.rec_size).toBe(10);
  await page.locator('#recsRoot [data-rc-size]').selectOption('20');
  await expect(rows(page)).toHaveCount(12); // 오늘 묶음은 12개뿐
  expect(await noticeText(page)).toContain('내일 묶음부터');
  await expect.poll(() => f.prefs.value?.rec_size).toBe(20);
  await page.locator('#recsRoot [data-rc-size]').selectOption('15');
  await expect.poll(() => f.prefs.value?.rec_size ?? null).toBe(null); // 기본 15는 칸을 지운다
  await page.reload();
  await openRecs(page, 1280);
  await expect(page.locator('#recsRoot [data-rc-size]')).toHaveValue('15');
});

test('추천: ▾ 날짜에서 지난 묶음을 고르면 그날 묶음(서버에 그 날짜)을 한 번에 바꿔 그린다', async ({ page }) => {
  const f = await boot(page, 1280);
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  const options = await page.locator('#recsRoot [data-rc-day] option').allTextContents();
  expect(options).toEqual(['오늘', '10.5.(월)']);
  await page.locator('#recsRoot [data-rc-day]').selectOption(YESTERDAY);
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).first().locator('.rc-open')).toHaveText('가상 기사 21');
  expect(f.store.asks.at(-1)).toEqual({ kind: 'read_recs', day: YESTERDAY });
  await page.locator('#recsRoot [data-rc-day]').selectOption(TODAY);
  await expect(rows(page)).toHaveCount(12);
});

test('추천: 관심 키워드 칸은 접혀 있다가 펼칠 때 서버에서 읽고, 줄을 누르면 읽을 거리에서 그 글을 연다', async ({ page }) => {
  const f = await boot(page, 1280);
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  expect(f.store.interestReads).toBe(0);
  await page.locator('#recsRoot [data-rc-kw] > summary').click();
  await expect(page.locator('#recsRoot [data-rc-kw-box]')).toContainText('가상주제');
  expect(f.store.interestReads).toBe(1);
  await rows(page).first().locator('.rc-open').click();
  await expect.poll(() => page.evaluate(() => window.KPTURouter?.current)).toBe('outside');
});

test('추천: 서버가 실패하면 [다시] 한 줄, 누르면 다시 받는다', async ({ page }) => {
  const f = await boot(page, 1280, { fail: true });
  await openRecs(page, 1280);
  await expect(page.locator('#recsRoot [data-rc-retry]')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  expect(f.store.asks).toHaveLength(1);
  await page.locator('#recsRoot [data-rc-retry]').click();
  await expect.poll(() => f.store.asks.length).toBe(2);
});

test('추천 ④ AI 갱신: 묶음을 그린 뒤 서버에 후보 만들기를 한 번 묻고, 새 후보가 생기면 알리고 펼친 키워드 칸에 후보로 보인다', async ({ page }) => {
  const f = await boot(page, 1280, { learn: 'added' });
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  await expect.poll(() => f.store.learns.length).toBe(1);
  expect(f.store.learns[0]).toEqual({ kind: 'now_interests' }); // 화면은 쓰임 이름만 보낸다(재료·작업공간 없음)
  expect(await noticeText(page)).toContain('관심 키워드 후보 1개');
  await page.locator('#recsRoot [data-rc-kw] > summary').click();
  await expect(page.locator('#recsRoot [data-rc-kw-box]')).toContainText('가상후보');
  await expect(page.locator('#recsRoot [data-rc-kw-box]')).toContainText('후보 1');
  await expect(rows(page)).toHaveCount(12); // 묶음은 그대로(후보는 확정해야 다음 묶음에)
  // 1분 안에 다시 들어와도 또 묻지 않는다.
  await page.locator('#appView>.app-nav').getByRole('link', { name: '추천', exact: true }).click();
  await expect(rows(page)).toHaveCount(12);
  expect(f.store.learns.length).toBe(1);
  expect(f.errors).toEqual([]);
});

test('추천 ④ AI 갱신: 서버가 실패해도 묶음·키워드 칸은 그대로, 알림 없음', async ({ page }) => {
  const f = await boot(page, 412, { learn: 'fail' });
  await openRecs(page, 412);
  await expect(rows(page)).toHaveCount(12);
  await expect.poll(() => f.store.learns.length).toBeGreaterThanOrEqual(1); // 폰 읽기 묶음은 읽을 거리 화면도 같은 쓰임을 물을 수 있다
  await expect(rows(page)).toHaveCount(12);
  await expect(page.locator('#kptuNotice .kptu-notice-text', { hasText: '관심 키워드 후보' })).toHaveCount(0);
  await page.locator('#recsRoot [data-rc-kw] > summary').click();
  await expect(page.locator('#recsRoot [data-rc-kw-box]')).toContainText('가상주제');
  expect(f.errors).toEqual([]);
});


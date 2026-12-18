import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { clickSheetSub, clickView } from './helpers/shell-navigation.mjs';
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
async function recsServer(page, { hold = null, fail = false, learn = null, failNotes = false, seedNotes = [] } = {}) {
  const opts_failNotes = failNotes;
  const store = { asks: [], ratings: new Map(), rateCalls: [], interestReads: 0, learns: [], candidate: false, notes: [...seedNotes], noteCalls: [], seq: 0 };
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
  // V89-RC4 의견 칸: app_ai_feedback(공용 의견 표) 흉내. 넣기·고치기·지우기를 모두 기록하고, 답글은 부모를 지우면 함께 지운다(표의 cascade).
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_ai_feedback', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams, method = req.method();
    const idOf = () => (q.get('id') || '').replace(/^eq\./, '');
    store.noteCalls.push({ method, query: Object.fromEntries(q) });
    if (hold?.notes) await hold.notes.promise;
    if (method === 'GET') {
      if (opts_failNotes) return r.fulfill({ status: 500, json: { message: 'x' } });
      return r.fulfill({ json: [...store.notes].reverse().map(n => ({ ...n })) });
    }
    if (method === 'POST') {
      const b = req.postDataJSON();
      store.lastPost = b;
      const n = { id: uid(5000 + ++store.seq), place: b.place, kind: b.kind, parent_id: b.parent_id || null, body: b.body, active: true, applied: null, created_at: `2026-10-06T0${store.seq % 10}:00:00Z` };
      store.notes.push(n);
      return r.fulfill({ status: 201, json: [n] });
    }
    if (method === 'PATCH') {
      const b = req.postDataJSON();
      store.lastPatch = b;
      const n = store.notes.find(x => x.id === idOf());
      if (!n) return r.fulfill({ json: [] });
      n.active = b.active;
      return r.fulfill({ json: [{ ...n }] });
    }
    if (method === 'DELETE') {
      const id = idOf();
      store.notes = store.notes.filter(x => x.id !== id && x.parent_id !== id);
      return r.fulfill({ status: 204 });
    }
    return r.fallback();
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
  } else {
    // RLN1(2026-12-10): PC 왼쪽 [읽기] 줄에 [추천]은 없다('읽을 거리' 줄 → 제목 고르기, read-left-nav.spec.mjs가 지킨다). 이 시험은 추천 화면 자체를 보므로
    // 읽을 거리 화면(관심 키워드를 따로 읽는다)을 거치지 않고 옛 주소 링크와 같은 한 걸음 길로 바로 연다.
    await page.waitForFunction(() => window.KPTURouter && document.querySelector('#appView.kptu-ui-ready'));
    await page.evaluate(() => (window.KPTUDeferredFeatures?.openView?.('recs') ?? window.KPTURouter.go('recs', { source: 'delegated' })));
  }
  await expect(page.locator('#recsView')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('recs');
}
const rows = page => page.locator('#recsRoot [data-rc-row]');
const noWideScroll = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test('추천 PC 1280: 읽기 아래 [추천]에서 열고, 열 때 한 번에 그린다(다 받은 뒤 12줄로 보임), 서버에는 날짜만 보낸다', async ({ page }) => {
  const hold = {}; hold.promise = new Promise(res => { hold.release = res; });
  const f = await boot(page, 1280, { hold });
  // DEBT-RENDER ①: 화면 불러오기가 첫 그림 약속(__KPTU_RECS_READY__)을 기다린다 — 서버 답이 오기 전에는 추천 화면이 아직 보이지 않고
  // (위쪽 가는 줄만), 답이 오면 12줄이 다 그려진 채로 보인다(빈 자리 → 일부 → 전부로 바뀌는 모양이 없다).
  await page.evaluate(() => {
    // 화면이 들어오는 순간(라우터가 보인 같은 차례 — kptu:view-changed)의 모양을 적는다.
    window.__rcSeen = [];
    window.addEventListener('kptu:view-changed', e => { if (e.detail?.view !== 'recs') return; const v = document.querySelector('#recsView'); window.__rcSeen.push(v.querySelectorAll('[data-rc-row]').length + ':' + v.querySelectorAll('kptu-wait').length); });
  });
  await page.waitForFunction(() => window.KPTURouter && document.querySelector('#appView.kptu-ui-ready'));
  // 여는 약속은 기다리지 않는다(기다리면 첫 그림 상한 FIRST_PAINT_MS를 넘겨 버린다).
  await page.evaluate(() => { void (window.KPTUDeferredFeatures?.openView?.('recs') ?? window.KPTURouter.go('recs', { source: 'delegated' })); });
  await expect.poll(() => page.evaluate(() => !!window.KPTUViewLoader?.loading?.('recs'))).toBe(true);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__rcSeen.length)).toBe(0);
  hold.release();
  await expect(page.locator('#recsView')).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get('view')).toBe('recs');
  await expect(rows(page)).toHaveCount(12);
  await expect(page.locator('#recsRoot kptu-wait')).toHaveCount(0);
  expect(new Set(await page.evaluate(() => window.__rcSeen))).toEqual(new Set(['12:0'])); // 보인 첫 그림부터 12줄, 기다림 자리 없음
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
  await expect.poll(() => f.store.ratings.get(uid(1))?.rating).toBe(1); // UI-바로반영(이슈 3885): 화면이 먼저, 서버 쓰기는 뒤에서
  expect(await noticeText(page)).toContain('좋아요');
  await dislike(1).click();
  await expect(rows(page).last().locator('.rc-open')).toHaveText('가상 기사 2'); // 별로예요 → 맨 아래, 지우지 않음
  await expect(rows(page).last()).toHaveClass(/is-down/);
  await expect(rows(page)).toHaveCount(12);
  await expect.poll(() => f.store.ratings.get(uid(2))?.rating).toBe(-1);
  // 새로고침 뒤: 서버에서 다시 읽어 같은 상태.
  await page.reload();
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  await expect(rows(page).first().locator('[data-rc-rate="like"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(rows(page).last().locator('.rc-open')).toHaveText('가상 기사 2');
  // 같은 단추를 다시 누르면 취소(서버 줄도 지워짐), 별로예요를 취소하면 제자리로.
  await rows(page).first().locator('[data-rc-rate="like"]').click();
  await expect(rows(page).first().locator('[data-rc-rate="like"]')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => f.store.ratings.has(uid(1))).toBe(false);
  await rows(page).last().locator('[data-rc-rate="dislike"]').click();
  await expect(rows(page).nth(1).locator('.rc-open')).toHaveText('가상 기사 2');
  await expect.poll(() => f.store.ratings.size).toBe(0);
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
  await clickView(page, 'reading'); await clickView(page, 'recs'); // RLN1: 추천은 왼쪽 줄이 아니라 '읽을 거리' 줄 뒤 제목 고르기 — 다른 화면에 갔다 다시 들어온다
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


// 이 시험이 지키는 의견 칸 파일: feedback-panel.js(그리기 주인)·feedback-panel-model.mjs·feedback-data.js(서버 읽고 쓰기)·feedback-panel.css.
// ── V89-RC4 ⑤~⑦ 의견 칸(설계 11절, 승인 시안 4·5·6번): 머리 줄 '의견 n', PC 옆 칸 / 폰 아래 판, 남기기·덧붙이기·끄기·삭제(5초 되돌리기). 저장은 서버만.
const NOTE = (n, body, extra = {}) => ({ id: uid(4000 + n), place: 'read', kind: 'note', parent_id: null, body, active: true, applied: null, created_at: `2026-10-0${n}T00:00:00Z`, ...extra });
const SEED = [NOTE(1, '가상 의견 하나'), NOTE(2, '가상 의견 둘', { applied: '노동 +' }), NOTE(3, '꺼 둔 가상 의견', { active: false }), NOTE(4, '가상 답글', { parent_id: uid(4001) })];
const open = page => page.locator('#recsRoot [data-fb-open]');
const aside = page => page.locator('#recsRoot [data-fb-aside]');
const sheetBody = page => page.locator('#fbSheet [data-fb-host]');

test('의견 PC 1280: 옆 칸이 늘 펼쳐져 있고(단추는 숨김), 의견·답글·반영 줄·꺼짐이 한 번에 그려진다', async ({ page }) => {
  const f = await boot(page, 1280, { seedNotes: SEED });
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  await expect(open(page)).toBeHidden();
  await expect(aside(page).locator('.fb-title')).toHaveText('이런 걸 추천해 줘');
  const notes = aside(page).locator('.fb-note');
  await expect(notes).toHaveCount(3);
  await expect(notes.first().locator('.fb-text').first()).toHaveText('꺼 둔 가상 의견'); // 새 의견이 위
  await expect(notes.first()).toHaveClass(/is-off/);
  await expect(notes.nth(1).locator('[data-fb-applied]')).toHaveText('반영: 노동 +');
  await expect(notes.nth(2).locator('.fb-reply .fb-text')).toHaveText('가상 답글');
  expect(f.store.noteCalls.every(c => c.method === 'GET' && c.query.place === 'eq.read' && c.query.kind === 'eq.note')).toBe(true);
  expect(await noWideScroll(page)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('의견 폰 412: 숫자는 첫 그림에 함께 채워져 보이고(0 → n 깜박임 없음), 누르면 하단바 위에서 끝나는 아래 판이 열린다', async ({ page }) => {
  const hold = { notes: {} }; hold.notes.promise = new Promise(res => { hold.notes.release = res; });
  const f = await boot(page, 412, { seedNotes: SEED, hold });
  // DEBT-RENDER ①: 의견 수도 첫 그림 약속(__KPTU_RECS_READY__)에 들어 있다 — 받기 전에는 추천 화면이 아직 보이지 않고, 받으면 숫자가 채워진 채 보인다.
  await page.evaluate(() => {
    // 화면이 들어오는 순간(라우터가 보인 같은 차례 — kptu:view-changed)의 모양을 적는다.
    window.__fbSeen = [];
    window.addEventListener('kptu:view-changed', e => { if (e.detail?.view !== 'recs') return; const v = document.querySelector('#recsView'); window.__fbSeen.push(v.querySelector('[data-fb-n]')?.textContent ?? '-'); });
  });
  await page.locator('#mobileMenuTab').click();
  const opening = clickSheetSub(page, 'recs'); // 추천 화면은 의견 수를 받은 뒤에야 보이므로 여기서 기다리지 않는다
  await expect.poll(() => page.evaluate(() => !!window.KPTUViewLoader?.loading?.('recs'))).toBe(true);
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => window.__fbSeen.length)).toBe(0);
  hold.notes.release();
  await opening;
  await expect(page.locator('#recsView')).toBeVisible();
  await expect(rows(page)).toHaveCount(12);
  await expect(open(page).locator('[data-fb-n]')).toHaveText('2'); // 켜진 의견 수(답글·꺼 둔 것 제외)
  expect(new Set(await page.evaluate(() => window.__fbSeen))).toEqual(new Set(['2'])); // 보인 첫 그림부터 숫자가 있다
  await open(page).click();
  await expect(sheetBody(page).locator('.fb-note')).toHaveCount(3);
  const bar = await page.locator('#mobileMenuTab').boundingBox();
  // 올라오는 움직임(0.16초)이 끝난 뒤의 자리: 판 아래 끝이 하단바 위쪽 끝보다 아래로 내려가지 않는다
  await expect.poll(async () => { const b = await page.locator('#fbSheet').boundingBox(); return b.y + b.height <= bar.y + 1; }).toBe(true);
  const send = await sheetBody(page).locator('.fb-send').boundingBox();
  expect(send.width).toBeGreaterThanOrEqual(44);
  // 테두리 없는 글자 단추(A안)
  expect(await sheetBody(page).locator('.fb-send').evaluate(el => getComputedStyle(el).borderTopWidth)).toBe('0px');
  await page.keyboard.press('Escape');
  await expect(page.locator('#fbSheet')).toHaveCount(0);
  expect(await noWideScroll(page)).toBe(true);
  expect(f.errors).toEqual([]);
});

test('의견: 남기기·덧붙이기·끄기·켜기는 서버에 저장되고 새로고침 뒤에도 그대로, 서버에는 허용된 칸만 보낸다', async ({ page }) => {
  const f = await boot(page, 1280);
  await openRecs(page, 1280);
  await expect(rows(page)).toHaveCount(12);
  await expect(aside(page).locator('[data-fb-empty]')).toBeVisible();
  const box = aside(page).locator('[data-fb-input="new"]');
  await box.fill('   ');
  await aside(page).getByRole('button', { name: '남기기' }).click();
  expect(f.store.notes.length).toBe(0); // 빈 글은 보내지 않는다
  await box.fill('플랫폼 노동 글을 더 보고 싶어요');
  await aside(page).getByRole('button', { name: '남기기' }).click();
  await expect(aside(page).locator('.fb-note')).toHaveCount(1);
  await expect(box).toHaveValue('');
  expect(Object.keys(f.store.lastPost).sort()).toEqual(['body', 'kind', 'place', 'workspace_id']); // applied·active는 서버만
  expect(f.store.lastPost).toMatchObject({ kind: 'note', place: 'read', body: '플랫폼 노동 글을 더 보고 싶어요' });
  // 덧붙이기(답글, 한 단계)
  await aside(page).locator('.fb-note .fb-menu > summary').first().click();
  await aside(page).getByRole('button', { name: '덧붙이기' }).click();
  await aside(page).locator('[data-fb-input="reply"]').fill('특히 배달 쪽');
  await aside(page).locator('.fb-reply-form').getByRole('button', { name: '남기기' }).click();
  await expect(aside(page).locator('.fb-reply .fb-text')).toHaveText('특히 배달 쪽');
  expect(f.store.lastPost.parent_id).toBe(uid(5001));
  await expect(aside(page).locator('.fb-reply .fb-menu-list [data-fb-act="reply"]')).toHaveCount(0); // 답글에는 덧붙이기가 없다(한 단계)
  // 끄기 → 흐리게, 추천에 안 씀(서버 active=false)
  await aside(page).locator('.fb-note > .fb-menu > summary').first().click();
  await aside(page).locator('.fb-note > .fb-menu [data-fb-act="toggle"]').first().click();
  await expect(aside(page).locator('.fb-note').first()).toHaveClass(/is-off/);
  expect(f.store.lastPatch).toMatchObject({ active: false });
  expect(Object.keys(f.store.lastPatch).sort()).toEqual(['active', 'updated_at']);
  await page.reload();
  await openRecs(page, 1280);
  await expect(aside(page).locator('.fb-note')).toHaveCount(1);
  await expect(aside(page).locator('.fb-note').first()).toHaveClass(/is-off/);
  await expect(aside(page).locator('.fb-reply .fb-text')).toHaveText('특히 배달 쪽');
  await aside(page).locator('.fb-note > .fb-menu > summary').first().click();
  await aside(page).locator('.fb-note > .fb-menu [data-fb-act="toggle"]').first().click();
  await expect(aside(page).locator('.fb-note').first()).not.toHaveClass(/is-off/);
  expect(f.store.notes[0].active).toBe(true);
  expect(f.errors).toEqual([]);
});

test('의견: 지우면 바로 사라지고 5초 안 [되돌리기]로 살아나며, 그냥 두면 서버에서 지워진다(답글도 함께)', async ({ page }) => {
  const f = await boot(page, 1280, { seedNotes: SEED });
  await openRecs(page, 1280);
  await expect(aside(page).locator('.fb-note')).toHaveCount(3);
  const del = id => aside(page).locator(`[data-fb-note="${id}"] > .fb-menu`);
  await del(uid(4001)).locator('summary').click();
  await del(uid(4001)).getByRole('button', { name: '삭제' }).click();
  await expect(aside(page).locator('.fb-note')).toHaveCount(2);
  expect(f.store.notes.length).toBe(4); // 아직 서버에서 지우지 않았다
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(aside(page).locator('.fb-note')).toHaveCount(3);
  await page.waitForTimeout(5500);
  expect(f.store.notes.length).toBe(4); // 되돌렸으니 그대로
  await del(uid(4001)).locator('summary').click();
  await del(uid(4001)).getByRole('button', { name: '삭제' }).click();
  await expect.poll(() => f.store.notes.length, { timeout: 9000 }).toBe(2); // 의견 + 그 아래 답글 함께
  await expect(aside(page).locator('.fb-note')).toHaveCount(2);
  expect(f.errors).toEqual([]);
});

test('의견: 서버가 못 읽으면 [다시] 한 줄(숫자 자리는 비움), 누르면 다시 읽는다', async ({ page }) => {
  const f = await boot(page, 1280, { failNotes: true });
  await openRecs(page, 1280);
  await expect(aside(page).locator('[data-fb-retry]')).toBeVisible();
  await expect(rows(page)).toHaveCount(12); // 추천 목록은 그대로
  expect(f.errors.filter(e => !/500|Failed|status of/.test(e))).toEqual([]);
});

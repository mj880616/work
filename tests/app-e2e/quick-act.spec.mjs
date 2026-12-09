import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { noticeText } from './helpers/small-notice.mjs';
// UI-바로반영(요청 #3885, 사용자 2026-12-09 "내 선택에 따른 반응은 일단 화면에서는 빠릿하게 보여주고 실제 처리는 백그라운드에서"):
// 홈 '읽을 만한 글'의 저장·숨기기는 누른 즉시(100ms 안) 줄이 빠지고, 서버 쓰기는 뒤에서 간다(공용 부품 app/quick-act.js — 줄 밀기 공용 부품 now-row-acts.js).
// 흉내 서버는 쓰기마다 2초 늦게 답한다. 실패하면 줄이 돌아오고 '저장하지 못했어요 [다시 시도]', 연달아 누르면 마지막 뜻만, 늦게 온 옛 읽기가
// 방금 누른 화면을 덮지 않고, 화면을 떠나도 요청은 끝까지 간다. 가짜 서버·가짜 글만 쓴다(home-reads-swipe.spec.mjs와 같은 표).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const EVENING = '2026-10-06T10:30:00Z';
const SLOW_MS = 2000, QUICK_MS = 100;
const uid = n => `00000000-0000-4000-8000-00000000000${n}`;
const READS = [1, 2, 3].map(n => ({ id: uid(n), title: `가상 소식 ${n}`, what: `가상 일 ${n}`, why: `담당 가상지부 ${n}`, source: '가상신문', at: '2026-10-06T00:10:00Z', url: `https://news.example.test/${n}` }));
const ROW = { day: '2026-10-06', reads: READS, reads_at: '2026-10-06T10:00:00Z', suggests: [], suggests_at: null, suggests_done: [] };

// srv.fail: 다음 쓰기를 거절(403)할지. srv.slow: 쓰기 지연(ms). srv.readHold: 처리 표시 읽기를 붙잡음.
async function boot(page, width, height) {
  await page.setViewportSize({ width, height });
  const srv = { errors: [], patches: [], keeps: [], started: [], ratings: [], rateWrites: [], reads: 0, fail: false, slow: SLOW_MS, news: new Map(READS.map(r => [r.id, { id: r.id, hidden_at: null, starred_at: null }])) };
  page.on('pageerror', e => srv.errors.push(e.message));
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const beforeLoad = async () => {
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/ai-assist', async r => {
      let body = null; try { body = r.request().postDataJSON(); } catch { body = null; }
      if (body?.kind !== 'home_day_picks') return r.fallback();
      return r.fulfill({ json: { ok: true, kind: 'home_day_picks', day: body.day, picks: ROW } });
    });
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_home_day_picks', r => r.fulfill({ json: [ROW] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_news_article_of', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && (u.pathname === '/rest/v1/app_news_items' || u.pathname === '/rest/v1/app_now_signals' || u.pathname === '/rest/v1/app_news_now_signals'), r => r.fulfill({ status: 200, json: [] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_news_marks', async r => {
      const req = r.request(), q = new URL(req.url()).searchParams;
      if (req.method() === 'GET') {
        srv.reads++;
        const ids = (/^in\.\((.*)\)$/.exec(q.get('article_id') || '')?.[1] || '').split(',').filter(Boolean);
        return r.fulfill({ json: ids.map(i => srv.news.get(i)).filter(Boolean).map(({ id, hidden_at }) => ({ article_id: id, hidden_at })) });
      }
      if (req.method() === 'PATCH') {
        const id = (q.get('article_id') || '').replace(/^eq\./, ''), body = req.postDataJSON(), row = srv.news.get(id);
        srv.started.push({ kind: 'hide', id, on: !!body.hidden_at });
        await wait(srv.slow);
        if (srv.fail) return r.fulfill({ status: 403, json: { message: 'denied' } });
        srv.patches.push({ id, body }); Object.assign(row, body);
        return r.fulfill({ json: [{ article_id: row.id, folder_id: null, hidden_at: row.hidden_at ?? null }] });
      }
      return r.fallback();
    });
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_reading_items', async r => {
      const req = r.request(), q = new URL(req.url()).searchParams;
      if (req.method() !== 'GET' || !q.has('news_article_id')) return r.fallback();
      const ids = (/^in\.\((.*)\)$/.exec(q.get('news_article_id') || '')?.[1] || '').split(',').filter(Boolean);
      return r.fulfill({ json: ids.map(i => srv.news.get(i)).filter(row => row?.starred_at).map(row => ({ news_article_id: row.id, saved_at: row.starred_at })) });
    });
    // 👍·👎 평가 표(지우고 넣기): 쓰기마다 2초 늦게 답한다.
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_read_ratings', async r => {
      const req = r.request();
      if (req.method() === 'GET') return r.fulfill({ json: srv.ratings.map(x => ({ news_article_id: x.id, outside_article_id: null, rating: x.rating })) });
      const q = new URL(req.url()).searchParams;
      srv.started.push({ kind: 'rate', method: req.method() });
      await wait(srv.slow);
      if (srv.fail) return r.fulfill({ status: 403, json: { message: 'denied' } });
      if (req.method() === 'DELETE') { const id = (q.get('news_article_id') || '').replace(/^eq\./, ''); srv.ratings = srv.ratings.filter(x => x.id !== id); srv.rateWrites.push({ del: id }); return r.fulfill({ status: 204, body: '' }); }
      const b = req.postDataJSON(); srv.ratings.push({ id: b.news_article_id, rating: b.rating }); srv.rateWrites.push({ put: b.news_article_id, rating: b.rating });
      return r.fulfill({ status: 201, body: '' });
    });
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_reading_keep', async r => {
      const body = r.request().postDataJSON(), row = srv.news.get(body.p_article);
      srv.started.push({ kind: 'keep', id: body.p_article, on: body.p_on });
      await wait(srv.slow);
      if (srv.fail) return r.fulfill({ status: 403, json: { message: 'denied' } });
      srv.keeps.push(body);
      const was = row.starred_at;
      row.starred_at = body.p_on ? (was || body.p_saved_at || new Date().toISOString()) : null;
      return r.fulfill({ json: body.p_on ? { ok: true, on: true, id: 'r-' + row.id, saved_at: row.starred_at, created: !was } : { ok: true, on: false, removed: was ? 1 : 0, saved_at: was } });
    });
  };
  await openHome(page, { beforeLoad, now: EVENING });
  return srv;
}
const item = (page, n) => page.locator(`#journalRoot [data-journal-read="${uid(n)}"]`);
const count = page => page.locator('#journalRoot [data-journal-reads] .journal-head-count');
// 누른 순간부터 그 줄이 화면에서 빠질 때까지(ms)를 화면 안에서 잰다(누름 = 첫 click, 캡처 단계).
async function watchGone(page, n) {
  await page.evaluate(id => {
    window.__quickGone = null; let t0 = 0;
    document.addEventListener('click', () => { t0 ||= performance.now(); }, { capture: true });
    const ob = new MutationObserver(() => {
      if (t0 && !document.querySelector(`#journalRoot [data-journal-read="${id}"]`)) { window.__quickGone = performance.now() - t0; ob.disconnect(); }
    });
    ob.observe(document.body, { subtree: true, childList: true });
  }, uid(n));
}
const goneMs = page => page.evaluate(() => window.__quickGone);
// 폰: 줄을 조금 밀어 칸을 열고 그 칸을 손가락으로 누른다(home-reads-swipe.spec.mjs와 같은 방법).
async function swipeOpen(page, locator) {
  await expect(async () => {
    await expect(locator).toBeVisible();
    await locator.evaluate(el => {
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const fire = (type, cx) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: y }));
      fire('pointerdown', x); for (let i = 1; i <= 10; i++) fire('pointermove', x - 5 * i); fire('pointerup', x - 50);
    });
    await expect(page.locator('[data-row-swipe-key="hide"]')).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 15000 });
}
// 줄을 조금 밀어 칸을 연다(어떤 칸이 보일지는 부르는 쪽이 기다린다).
async function swipeOpenAny(page, locator) {
  await expect(locator).toBeVisible();
  await locator.evaluate(el => {
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const fire = (type, cx) => el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: cx, clientY: y }));
    fire('pointerdown', x); for (let i = 1; i <= 10; i++) fire('pointermove', x - 6 * i); fire('pointerup', x - 60);
  });
}
async function tapKey(page, key) {
  const b = page.locator(`[data-row-swipe-key="${key}"]`);
  await b.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true });
  await b.dispatchEvent('click');
}
// 폭마다 누르는 법: 폰 = 밀어 연 칸, PC = 줄에 마우스를 올리면 나오는 단추.
async function press(page, width, n, key) {
  if (width < 760) { await swipeOpen(page, item(page, n)); await tapKey(page, key); return; }
  await item(page, n).hover();
  await item(page, n).locator(`[data-now-act="${key}"]`).click();
}

for (const [width, height] of [[1280, 900], [412, 900]]) {
  test.describe(`${width}`, () => {
    test(`${width}: 숨기기·저장은 누른 즉시(100ms 안) 줄이 빠지고 서버(2초 늦음)는 뒤에서, [되돌리기]도 즉시`, async ({ page }) => {
      test.setTimeout(90000);
      const srv = await boot(page, width, height);
      await expect(count(page)).toHaveText('3');
      await watchGone(page, 1);
      await press(page, width, 1, 'hide');
      await expect.poll(() => goneMs(page)).not.toBeNull();
      expect(await goneMs(page)).toBeLessThan(QUICK_MS);
      await expect(count(page)).toHaveText('2');
      expect(await noticeText(page)).toBe('숨겼어요'); // 알림도 서버를 기다리지 않는다
      expect(srv.patches).toEqual([]); // 아직 서버는 답하기 전
      // [되돌리기]도 누르는 즉시 줄이 돌아온다 — 첫 쓰기(2초)가 아직 도는 중이라 서버는 그 뒤에 차례대로.
      const back = Date.now();
      await page.locator('#kptuNotice .kptu-notice-undo').click();
      await expect(item(page, 1)).toBeAttached({ timeout: 1000 });
      expect(Date.now() - back).toBeLessThan(SLOW_MS);
      expect(srv.patches).toEqual([]);
      await expect.poll(() => srv.patches.length, { timeout: 8000 }).toBe(2);
      expect(srv.patches.map(p => [p.id, !!p.body.hidden_at])).toEqual([[uid(1), true], [uid(1), false]]);
      await expect(item(page, 1)).toBeAttached();

      await watchGone(page, 2);
      await press(page, width, 2, 'save');
      await expect.poll(() => goneMs(page)).not.toBeNull();
      expect(await goneMs(page)).toBeLessThan(QUICK_MS);
      expect(await noticeText(page)).toBe('저장한 글에 넣었어요');
      expect(srv.keeps).toEqual([]);
      await expect.poll(() => srv.keeps.length, { timeout: 6000 }).toBe(1);
      expect(srv.keeps[0]).toMatchObject({ p_article: uid(2), p_on: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      expect(srv.errors).toEqual([]);
    });

    test(`${width}: 서버가 거절하면 줄이 돌아오고 '저장하지 못했어요 [다시 시도]' — 다시 시도는 같은 뜻을 즉시 화면에, 서버에 다시`, async ({ page }) => {
      test.setTimeout(90000);
      const srv = await boot(page, width, height);
      await expect(count(page)).toHaveText('3');
      srv.fail = true;
      await press(page, width, 1, 'hide');
      await expect(item(page, 1)).toHaveCount(0);
      await expect(item(page, 1)).toBeAttached({ timeout: 6000 }); // 거절 → 되돌림
      await expect(count(page)).toHaveText('3');
      const notice = page.locator('#kptuNotice:not([hidden])');
      await expect(notice).toHaveClass(/error/);
      await expect(notice.locator('.kptu-notice-text')).toHaveText('저장하지 못했어요');
      const retry = notice.locator('.kptu-notice-action', { hasText: '다시 시도' });
      await expect(retry).toBeVisible();
      srv.fail = false;
      await retry.click();
      await expect(item(page, 1)).toHaveCount(0, { timeout: 500 });
      await expect.poll(() => srv.patches.length, { timeout: 6000 }).toBe(1);
      expect(srv.patches[0].body.hidden_at).toBeTruthy();
      await page.waitForTimeout(300);
      await expect(item(page, 1)).toHaveCount(0);
      expect(srv.errors).toEqual([]);
    });
  });
}

test('412: 연달아 누르면(저장 → 되돌리기 → 다시 저장) 화면은 마지막 뜻, 서버는 차례대로 마지막 뜻으로 끝난다', async ({ page }) => {
  test.setTimeout(90000);
  const srv = await boot(page, 412, 900);
  await expect(count(page)).toHaveText('3');
  await press(page, 412, 1, 'save');
  await expect(item(page, 1)).toHaveCount(0);
  await page.locator('#kptuNotice .kptu-notice-undo').click(); // 첫 쓰기가 아직 도는 사이 되돌리기
  await expect(item(page, 1)).toBeAttached();
  await press(page, 412, 1, 'save'); // 또 저장 — 가운데 '빼기'는 보내지 않고 마지막 뜻만 남는다
  await expect(item(page, 1)).toHaveCount(0);
  await expect.poll(() => srv.keeps.length, { timeout: 10000 }).toBe(2);
  await page.waitForTimeout(SLOW_MS + 500);
  expect(srv.keeps.map(k => k.p_on)).toEqual([true, true]); // 앞 요청이 끝난 뒤에 하나씩, 가운데 뜻은 건너뜀
  expect(srv.started.filter(s => s.kind === 'keep').length).toBe(2); // 같은 글 요청이 겹쳐 가지 않았다
  expect(srv.news.get(uid(1)).starred_at).toBeTruthy();
  await expect(item(page, 1)).toHaveCount(0);
  expect(srv.errors).toEqual([]);
});

test('412: 서버 쓰기가 도는 사이 홈을 다시 열어도 옛 처리 표시가 방금 숨긴 줄을 되살리지 않는다', async ({ page }) => {
  test.setTimeout(90000);
  const srv = await boot(page, 412, 900);
  await expect(count(page)).toHaveText('3');
  await press(page, 412, 1, 'hide');
  await expect(item(page, 1)).toHaveCount(0);
  const before = srv.reads;
  await page.evaluate(() => window.KPTURouter.go('diary'));
  await page.evaluate(() => window.KPTURouter.go('home'));
  await page.waitForTimeout(800); // 쓰기(2초)가 끝나기 전
  await expect(item(page, 1)).toHaveCount(0);
  expect(srv.reads).toBe(before); // 쓰기가 들어가기 전에는 처리 표시를 읽지 않는다(옛 값이 덮지 않게)
  await expect.poll(() => srv.patches.length, { timeout: 6000 }).toBe(1);
  await expect.poll(() => srv.reads, { timeout: 6000 }).toBeGreaterThan(before); // 들어간 뒤에 읽는다
  await page.waitForTimeout(300);
  await expect(item(page, 1)).toHaveCount(0);
  expect(srv.errors).toEqual([]);
});

test('1280: 누른 뒤 곧바로 다른 화면으로 떠나도 요청은 끝까지 간다(서버에 들어감), 쓰기는 keepalive, 앱을 닫는 순간 기다리던 뜻도 바로 보낸다', async ({ page }) => {
  test.setTimeout(90000);
  const srv = await boot(page, 1280, 900);
  await expect(count(page)).toHaveText('3');
  // 쓰기 요청에 keepalive가 붙는지(화면 안 fetch를 지켜봄 — 값은 적지 않고 주소 이름·keepalive만).
  await page.evaluate(() => {
    const real = window.fetch; window.__keep = [];
    window.fetch = (url, init = {}) => { if (init.method && init.method !== 'GET') window.__keep.push({ path: new URL(String(url), location.href).pathname, keepalive: !!init.keepalive }); return real(url, init); };
  });
  await press(page, 1280, 1, 'save');
  await page.evaluate(() => window.KPTURouter.go('diary'));
  await expect.poll(() => srv.keeps.length, { timeout: 6000 }).toBe(1);
  expect(srv.keeps[0]).toMatchObject({ p_article: uid(1), p_on: true });
  expect(await page.evaluate(() => window.__keep.filter(k => k.path.endsWith('/rpc/app_reading_keep')))).toEqual([{ path: '/rest/v1/rpc/app_reading_keep', keepalive: true }]);
  // 앱을 닫는 순간(pagehide): 앞 쓰기(2초)가 끝나기를 기다리던 마지막 뜻도 바로 보낸다(닫힌 뒤에는 차례를 기다릴 수 없다).
  await page.evaluate(() => window.KPTURouter.go('home'));
  await expect(item(page, 2)).toBeVisible();
  await press(page, 1280, 2, 'save');
  await page.locator('#kptuNotice .kptu-notice-undo').click(); // 첫 쓰기가 도는 사이 되돌리기 → 줄에서 기다림
  await page.waitForTimeout(300);
  expect(srv.started.filter(s => s.kind === 'keep' && s.id === uid(2)).map(s => s.on)).toEqual([true]);
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
  await expect.poll(() => srv.started.filter(s => s.kind === 'keep' && s.id === uid(2)).map(s => s.on), { timeout: 1000 }).toEqual([true, false]);
  expect(await page.evaluate(() => window.__keep.filter(k => k.path.endsWith('/rpc/app_reading_keep')).every(k => k.keepalive))).toBe(true);
  await expect.poll(() => srv.keeps.length, { timeout: 8000 }).toBe(3);
  expect(srv.errors).toEqual([]);
});

test('412: 👍 평가는 누른 즉시 알림·칸이 바뀌고(서버 2초 늦음), 거절하면 값이 돌아온다', async ({ page }) => {
  test.setTimeout(90000);
  const srv = await boot(page, 412, 900);
  await expect(count(page)).toHaveText('3');
  const like = page.locator('.row-swipe-pair [data-row-swipe-key="like"]');
  const open = async () => { await expect(async () => { await swipeOpenAny(page, item(page, 1)); await expect(like).toBeVisible({ timeout: 1000 }); }).toPass({ timeout: 15000 }); };
  await open();
  const t0 = Date.now();
  await like.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true });
  await like.dispatchEvent('click');
  expect(await noticeText(page)).toBe('좋아요 — 다음 추천에 반영해요');
  expect(Date.now() - t0).toBeLessThan(SLOW_MS); // 서버 답(2초)을 기다리지 않았다
  expect(srv.rateWrites).toEqual([]);
  await open();
  await expect(like).toHaveAttribute('aria-pressed', 'true'); // 다시 열면 이미 눌림(메모리 값이 먼저 바뀜)
  await expect.poll(() => srv.rateWrites.length, { timeout: 8000 }).toBe(2); // 지우고 넣기
  expect(srv.rateWrites[1]).toEqual({ put: uid(1), rating: 1 });
  // 서버 거절: 값이 돌아오고 공용 알림.
  srv.fail = true;
  await like.dispatchEvent('pointerdown', { pointerType: 'touch', isPrimary: true, bubbles: true });
  await like.dispatchEvent('click'); // 같은 단추 = 취소
  expect(await noticeText(page)).toBe('좋아요를 취소했어요');
  await expect(page.locator('#kptuNotice:not([hidden]) .kptu-notice-text')).toHaveText('저장하지 못했어요', { timeout: 8000 });
  await open();
  await expect(like).toHaveAttribute('aria-pressed', 'true');
  expect(srv.errors).toEqual([]);
});

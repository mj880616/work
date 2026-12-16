import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
// HOME-읽을만한글넓힘(사용자 2026-11-28: 아침 메일 '오늘 읽을 글' 대신 홈 '읽을 만한 글'): 폰 412·PC 1280.
// - 줄마다 '왜'·'요지' 두 줄(home-day-fill.js), 줄을 누르면 그 글의 글 보기(News 글 상세, ?view=news)로(journal.js openRead).
// - 칸 머리 ⋯ → [관심 주제] 창(now-interests.js defaults + home-read-topics.mjs): 기본 주제가 '기본' 표시로 보이고,
//   기본 주제 [빼기]는 서버 표 app_now_interests에 'dropped' 줄 하나, [+ 더하기]는 'confirmed' 줄 하나(새 저장소 없음).
// 가짜 서버만 쓴다. 시계: 2026-10-06 19:30 KST(home-day-picks.spec.mjs와 같음).
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const EVENING = '2026-10-06T10:30:00Z';
const uid = n => `00000000-0000-4000-8000-00000000000${n}`;
const READS = [
  { id: uid(1), title: '가상 공공기관 경영평가의 그늘', what: '숫자 평가가 현장 안전을 밀어낸다는 주장', why: '관심 주제 공공기관 정책과 이어짐', source: '가상신문 사설·칼럼', at: '2026-10-06T00:10:00Z', url: 'https://news.example.test/1' },
  { id: uid(2), title: 'Synthetic rail and public money', what: '해외 철도 재정 구조를 비교한 장문', why: '철도·공공교통 관심 주제', source: 'PSI', at: '2026-10-05T03:00:00Z', url: 'https://news.example.test/2' },
];
const ROW = { day: '2026-10-06', reads: READS, reads_at: '2026-10-06T10:00:00Z', suggests: [], suggests_at: null, suggests_done: [] };

async function boot(page, width, height, { interests = [] } = {}) {
  await page.setViewportSize({ width, height });
  const errors = [], posts = [], patches = [], state = { interests: structuredClone(interests) };
  page.on('pageerror', e => errors.push(e.message));
  const beforeLoad = async () => {
    await page.route(u => u.origin === SB && u.pathname === '/functions/v1/ai-assist', async r => {
      let body = null; try { body = r.request().postDataJSON(); } catch { body = null; }
      if (body?.kind !== 'home_day_picks') return r.fallback();
      return r.fulfill({ json: { ok: true, kind: 'home_day_picks', day: body.day, picks: ROW } });
    });
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_home_day_picks', r => r.fulfill({ json: [ROW] }));
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/rpc/app_news_article_of', r => r.fulfill({ json: [] }));
    await page.route(u => u.origin === SB && (u.pathname === '/rest/v1/app_news_marks' || u.pathname === '/rest/v1/app_reading_items'), r => r.request().method() === 'GET' ? r.fulfill({ json: [] }) : r.fallback());
    await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_now_interests', async r => {
      const req = r.request();
      if (req.method() === 'GET') return r.fulfill({ json: state.interests });
      if (req.method() === 'POST') {
        const b = req.postDataJSON(); posts.push(b);
        const row = { id: `i${posts.length}`, topic: b.topic, state: b.state, origin: 'user', reason: null, decided_at: b.decided_at, created_at: EVENING };
        state.interests.push(row);
        return r.fulfill({ status: 201, json: [row] });
      }
      if (req.method() === 'PATCH') {
        const id = new URL(req.url()).searchParams.get('id')?.replace(/^eq\./, ''), b = req.postDataJSON(); patches.push({ id, ...b });
        if (state.gate) await state.gate;
        const row = state.interests.find(x => x.id === id);
        if (!row) return r.fulfill({ status: 404, json: [] });
        Object.assign(row, b);
        return r.fulfill({ json: [row] });
      }
      return r.fulfill({ status: 500, json: {} });
    });
  };
  await openHome(page, { beforeLoad, now: EVENING });
  return { errors, posts, patches, state };
}
const reads = page => page.locator('#journalRoot [data-journal-fill] [data-journal-reads]');

for (const [width, height] of [[412, 915], [1280, 900]]) {
  test(`${width}: 줄마다 '왜'·'요지' 두 줄, 줄을 누르면 그 글 보기(News)로`, async ({ page }) => {
    const f = await boot(page, width, height);
    const first = reads(page).locator(`[data-journal-read="${uid(1)}"]`);
    await expect(first).toBeVisible();
    await expect(first.locator('[data-journal-read-why]')).toHaveText('왜: 관심 주제 공공기관 정책과 이어짐');
    await expect(first.locator('[data-journal-read-what]')).toHaveText('요지: 숫자 평가가 현장 안전을 밀어낸다는 주장');
    // '왜'가 '요지' 위(두 줄, 같은 왼쪽 끝).
    const why = await first.locator('[data-journal-read-why]').boundingBox(), what = await first.locator('[data-journal-read-what]').boundingBox();
    expect(why.y).toBeLessThan(what.y);
    expect(Math.abs(why.x - what.x)).toBeLessThan(2);
    await first.locator('.journal-read-title').click();
    await expect(page).toHaveURL(/[?&]view=news\b/);
    expect(f.errors).toEqual([]);
  });

  test(`${width}: 칸 머리 [관심 주제] — 기본 주제가 '기본'으로 보이고, 빼기·더하기는 관심 주제 표에 한 줄씩`, async ({ page }) => {
    const f = await boot(page, width, height, { interests: [{ id: 'c1', topic: '기후 위기', state: 'confirmed', origin: 'user', reason: null, decided_at: EVENING, created_at: EVENING }] });
    await expect(reads(page)).toBeVisible();
    await reads(page).locator('[data-journal-reads-topics]').click(); // 요청 3791 MU2-7: 하나짜리 ⋯ 대신 머리 [관심 주제] 단추
    const modal = page.locator('#homeReadTopics');
    await expect(modal).toBeVisible();
    const box = modal.locator('[data-home-read-topics]');
    await expect(box.locator('[data-ni-row]').filter({ hasText: '기후 위기' })).toHaveCount(1);
    const def = box.locator('[data-ni-row][data-ni-default]').filter({ hasText: '아스날' });
    await expect(def).toContainText('기본');
    await expect(box.locator('[data-ni-row][data-ni-default]')).toHaveCount(9);
    await def.getByRole('button', { name: '빼기' }).click();
    await expect.poll(() => f.posts.length).toBe(1);
    expect(f.posts[0]).toMatchObject({ workspace_id: 'w', topic: '아스날', state: 'dropped' });
    await expect(box.locator('[data-ni-row][data-ni-default]')).toHaveCount(8);
    await expect(box.locator('[data-ni-row]').filter({ hasText: '아스날' })).toHaveCount(0);
    await box.locator('[data-ni-add-input]').fill('기후 위기');
    await box.locator('[data-ni-add-form] button[type=submit]').click();
    await expect(box.locator('.ni-note')).toHaveText('이미 있음');
    await box.locator('[data-ni-add-input]').fill('공공기관 정책');
    await box.locator('[data-ni-add-form] button[type=submit]').click();
    await expect(box.locator('.ni-note')).toHaveText('이미 있음'); // 기본 주제와 같은 이름도 겹침
    await box.locator('[data-ni-add-input]').fill('도시 재생');
    await box.locator('[data-ni-add-form] button[type=submit]').click();
    await expect.poll(() => f.posts.length).toBe(2);
    expect(f.posts[1]).toMatchObject({ topic: '도시 재생', state: 'confirmed' });
    // 창은 화면 안(폰 하단바에 가리지 않음)이고 머리 줄 ×로 닫힌다(닫기만 하는 창이라 아래 [닫기] 없음).
    const card = await modal.locator('.sfm-card').boundingBox();
    expect(card.y + card.height).toBeLessThanOrEqual(height);
    await modal.locator('[data-sfm-close]').click();
    await expect(modal).toHaveCount(0);
    expect(f.errors).toEqual([]);
  });

  // DESIGN-반복단추 나머지(2026-11-29 사용자 신고 '관심 주제 창 단추'): 줄마다 [확정][수정][빼기]는 줄 오른쪽 끝 글자 단추(테두리 0),
  // 줄마다 같은 x(±1px)·누르는 범위 44px, 까닭은 주제 아래 한 줄(말줄임·눌러 펼침), 아래 [닫기] 없이 머리 줄 ×. 동작은 그대로 서버 저장.
  test(`${width}: 관심 주제 창 — 줄 끝 글자 단추 같은 자리, 테두리 단추 0, 까닭 한 줄 접기, [확정]·[수정]·[빼기] 서버 저장`, async ({ page }) => {
    const long = '최근 저장한 글 여러 편이 같은 이야기를 다루고 있어 관심 주제로 두면 읽을 만한 글을 더 잘 고를 수 있어 보여요 — 길게 써서 한 줄을 넘기는 까닭';
    const f = await boot(page, width, height, { interests: [
      { id: 'k1', topic: '가상 철도 정책', state: 'candidate', origin: 'ai', reason: long, decided_at: null, created_at: EVENING },
      { id: 'k2', topic: '가상 돌봄', state: 'candidate', origin: 'ai', reason: '짧은 까닭', decided_at: null, created_at: EVENING },
      { id: 'k3', topic: '가상 지역 소식 아주 긴 이름', state: 'candidate', origin: 'ai', reason: null, decided_at: null, created_at: EVENING },
    ] });
    await reads(page).locator('[data-journal-reads-topics]').click(); // 요청 3791 MU2-7: 하나짜리 ⋯ 대신 머리 [관심 주제] 단추
    const modal = page.locator('#homeReadTopics'), box = modal.locator('[data-home-read-topics]');
    await expect(box.locator('[data-ni-row]').first()).toBeVisible();
    await expect(modal.locator('.sfm-foot, [data-sfm-ok]')).toHaveCount(0);
    await expect(modal.locator('[data-sfm-close]')).toBeVisible();
    // 줄 안 단추: 테두리·바탕 없음(글자 단추), 오른쪽 끝 같은 x, 누르는 범위 44px.
    const look = await box.locator('[data-ni-row] .row-acts button').evaluateAll(list => list.map(b => {
      const cs = getComputedStyle(b), r = b.getBoundingClientRect(), row = b.closest('[data-ni-row]').getBoundingClientRect();
      return { text: b.textContent.trim(), border: parseFloat(cs.borderTopWidth) + parseFloat(cs.borderLeftWidth), bg: cs.backgroundColor, after: parseFloat(getComputedStyle(b, '::after').height), right: r.right, last: !b.nextElementSibling, rowRight: row.right, top: r.top, rowTop: row.top, rowBottom: row.bottom };
    }));
    expect(look.length).toBeGreaterThanOrEqual(9 * 2 + 3 * 3);
    for (const b of look) {
      expect(b.border, b.text).toBe(0);
      expect(b.bg, b.text).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
      expect(b.after, b.text).toBe(44);
      expect(b.top, b.text).toBeGreaterThanOrEqual(b.rowTop - 1);
    }
    const rights = look.filter(b => b.last).map(b => b.right);
    expect(Math.max(...rights) - Math.min(...rights)).toBeLessThanOrEqual(1);
    for (const b of look.filter(x => x.last)) expect(Math.abs(b.rowRight - b.right)).toBeLessThanOrEqual(1);
    // 까닭: 주제 아래 한 줄(말줄임), 누르면 펼침.
    const k1 = box.locator('[data-ni-row="k1"]'), sum = k1.locator('.ni-reason > summary');
    const one = await sum.evaluate(el => ({ h: el.getBoundingClientRect().height, lh: parseFloat(getComputedStyle(el).lineHeight), ws: getComputedStyle(el).whiteSpace, topicBottom: el.closest('[data-ni-row]').querySelector('.ni-topic').getBoundingClientRect().bottom, top: el.getBoundingClientRect().top }));
    expect(one.ws).toBe('nowrap');
    expect(one.h).toBeLessThanOrEqual(one.lh + 1);
    expect(one.top).toBeGreaterThanOrEqual(one.topicBottom - 1);
    // 단추는 주제 이름 줄 높이(까닭 줄이 있어도 위·아래로 옮겨 다니지 않음).
    const sameLine = await k1.evaluate(row => { const t = row.querySelector('.ni-topic').getBoundingClientRect(), b = row.querySelector('.row-acts button').getBoundingClientRect(); return Math.abs((t.top + t.bottom) / 2 - (b.top + b.bottom) / 2); });
    expect(sameLine).toBeLessThanOrEqual(3);
    await sum.click();
    expect(await sum.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThan(one.h + 4);
    await page.screenshot({ path: test.info().outputPath(`home-read-topics-${width}.png`) });
    // 동작 그대로: [확정] = 그 줄 confirmed, [빼기] = dropped, [수정] = 이름 바꿔 확정(모두 서버 PATCH).
    await k1.getByRole('button', { name: '확정', exact: true }).click();
    await expect.poll(() => f.patches.length).toBe(1);
    expect(f.patches[0]).toMatchObject({ id: 'k1', state: 'confirmed' });
    // [빼기] 저장 답이 [수정] 칸에 글을 쓴 뒤에 와서 창을 다시 그려도 쓰던 글은 그대로다(DAYFIX3: 다시 그리기가 글을 처음 이름으로 되돌려 [저장]이 아무것도 안 보내던 흔들림).
    let release; f.state.gate = new Promise(resolve => { release = resolve; });
    await box.locator('[data-ni-row="k2"]').getByRole('button', { name: '빼기', exact: true }).click();
    await expect.poll(() => f.patches.length).toBe(2);
    expect(f.patches[1]).toMatchObject({ id: 'k2', state: 'dropped' });
    await box.locator('[data-ni-row="k3"]').getByRole('button', { name: '수정', exact: true }).click();
    await box.locator('[data-ni-edit-input]').fill('가상 지역 소식');
    f.state.gate = null; release();
    await expect(box.locator('[data-ni-row="k2"]')).toHaveCount(0);
    await expect(box.locator('[data-ni-edit-input]')).toHaveValue('가상 지역 소식');
    await expect(box.locator('[data-ni-edit-input]')).toBeFocused();
    await box.locator('[data-ni-edit-form] button[type=submit]').click();
    await expect.poll(() => f.patches.length).toBe(3);
    expect(f.patches[2]).toMatchObject({ id: 'k3', topic: '가상 지역 소식', state: 'confirmed' });
    await expect(box.locator('[data-ni-row]').filter({ hasText: '가상 지역 소식' })).toHaveCount(1);
    expect(f.errors).toEqual([]);
  });
}

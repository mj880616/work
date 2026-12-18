import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { noteViewBtn } from './helpers/note-view.mjs';

// S67-48 노트 태그 칸(요청함 11/20 21:52 "노트에 태그 설정 가능하게 폴더가 달라도 태그로 모아볼 수 있게 / 태그는 복수설정 가능"):
// 노트 읽기 머리 줄의 칩 + [+ 태그] → 지금까지 쓴 태그(많이 쓴 순)에서 고르거나 새로 써서 여러 개, 칩 ×로 빼기. [태그] 보기는 폴더와 상관없이 모으고 여러 태그는 '그리고'.
// V90-TG1(#3777, 2026-12-08 사용자 결정): 태그 원본은 노트 표 태그 칸(app_notes.tags) 하나. 본문·제목의 #글자는 태그가 아니고, 태그 칸에서
// 더하기·빼기·이름 바꾸기는 본문을 건드리지 않는다(저장 요청에 본문이 없거나 그대로). 잠긴 폴더 노트는 풀기 전 태그 목록·모아 보기에 들어가지 않는다.
// 폰 412·PC 1280. 이름·글은 지어낸 것.
test.use({ hasTouch: true });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const U = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const FA = U(1), FB = U(2), FL = U(3);
// 화면 사진: KPTU_SHOTS=폴더 이면 그 폴더에 남긴다(검토용, 저장소에 넣지 않음).
const shot = (page, name) => process.env.KPTU_SHOTS ? page.screenshot({ path: `${process.env.KPTU_SHOTS}/${name}.png` }) : null;

// NOTE-태그단추키움(2026-11-28 사용자 요청): [+ 태그] 글자는 본문 단추 크기(--ds-text-button), 누르는 높이는 --ds-compact-height 이상. 읽기·수정 같은 부품.
async function expectTagAddBig(add) {
  // 수정 중에는 태그 줄이 잠깐 쉬었다가(paintEditTags 250ms) 다시 그려지므로, 떨어진 단추를 재지 않고 맞을 때까지 다시 잰다.
  await expect.poll(() => add.evaluate(el => {
    if (!el.isConnected) return 'detached';
    const probe = document.createElement('span'); probe.style.cssText = 'position:absolute;visibility:hidden;font-size:var(--ds-text-button)'; document.body.append(probe);
    const token = parseFloat(getComputedStyle(probe).fontSize); probe.remove();
    const font = parseFloat(getComputedStyle(el).fontSize), h = el.getBoundingClientRect().height;
    return font === token && font >= 13 && h >= 32 ? 'ok' : `font ${font}/${token} h ${h}`;
  }), { timeout: 5000 }).toBe('ok');
}
async function fixture(page, width) {
  await page.setViewportSize({ width, height: 900 });
  const errors = [], patches = [];
  page.on('pageerror', e => errors.push(e.message));
  const folders = [
    { id: FA, workspace_id: 'w', parent_id: null, name: '회의', sort_order: 1024, created_at: '2026-10-01T00:00:00Z' },
    { id: FB, workspace_id: 'w', parent_id: null, name: '자료', sort_order: 2048, created_at: '2026-10-01T00:00:00Z' },
    { id: FL, workspace_id: 'w', parent_id: null, name: '비밀', sort_order: 3072, created_at: '2026-10-01T00:00:00Z' },
  ];
  const row = (id, title, raw_text, updated_at, folder, tags) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text, occurred_at: updated_at, created_at: updated_at, updated_at, archived_at: null, ai_export_allowed: true, attachments: [], metadata: { folder_id: folder.id, folder: folder.name }, tags });
  // 본문의 #본문글자·#가짜태그·제목의 #제목글자는 태그가 아니다(태그 칸에 없음).
  const rows = [
    row('n1', '첫 노트 #제목글자', '오늘 정리한 글 #가짜태그', '2026-10-16T01:00:00Z', folders[0], []),
    row('n2', '다른 폴더 노트', '본문 중간 #본문글자 이야기', '2026-10-12T01:00:00Z', folders[1], ['교섭', '현장']),
    row('n3', '교섭 둘째', '둘째 글', '2026-10-11T01:00:00Z', folders[1], ['교섭', '현장']),
    row('n4', '잠긴 노트', '잠긴 글', '2026-10-10T01:00:00Z', folders[2], ['교섭', '비밀태그']),
  ];
  await openHome(page, { beforeLoad: async () => {
    await page.route(u => u.origin === SB && u.pathname.startsWith('/rest/v1/rpc/app_lock_'), route => {
      const name = new URL(route.request().url()).pathname.split('/').pop();
      const json = v => route.fulfill({ contentType: 'application/json', body: JSON.stringify(v) });
      if (name === 'app_lock_read') return json({ has_pin: true, features: [], relock: '5m', left: 5, blocked_until: null });
      if (name === 'app_lock_note_folders') return json({ folders: [FL], covered: [FL], top_names: ['비밀'] });
      return route.fulfill({ status: 404, body: '' });
    });
  } });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'));
    if (req.method() === 'GET') return r.fulfill({ json: structuredClone(rows.filter(pick).slice(Number(q.get('offset') || 0))) });
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(), i = rows.findIndex(pick);
      // 노트 저장 길(saveNoteDoc): 읽은 판(updated_at)이 그대로일 때만 바뀐다.
      if (i < 0 || 'eq.' + rows[i].updated_at !== q.get('updated_at')) return r.fulfill({ json: [] });
      patches.push({ id: rows[i].id, ...body });
      rows[i] = { ...rows[i], ...body };
      return r.fulfill({ json: [structuredClone(rows[i])] });
    }
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.fulfill({ json: structuredClone(folders) }));
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_comments', r => r.fulfill({ json: [] }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator('[data-nx-count]')).toHaveText('노트 · 4');
  return { errors, patches, rows };
}
const press = async (page, l, width) => { await expect(l).toBeVisible(); if (width < 761) await l.tap(); else await l.click(); };
const view = (page, name) => noteViewBtn(page, name); // MENU125b: 보드·달력은 아래 막대·왼쪽 메뉴 칸
const readChips = page => page.locator('[data-note-meta-tags] [data-note-tag]');
const titles = page => page.locator('#noteRows .basket-title-text');

const chipsOf = page => page.locator('[data-note-edit-tag-chips] .note-meta-tag');
const bodyKeys = p => Object.keys(p).filter(k => ['raw_text', 'doc', 'title'].includes(k));
for (const width of [412, 1280]) {
  test(`태그 칸: 본문 #글자는 태그 아님 → 칩으로 두 개 붙이기(본문 그대로) → [태그] 보기(그리고) → × 빼기 → 수정 중 붙이기·이름 바꾸기·빼기 → 다시 불러와도 그대로 (${width})`, async ({ page }) => {
    const { errors, patches, rows } = await fixture(page, width);
    await press(page, view(page, 'list'), width);
    // 목록 줄 오른쪽에 그 노트 태그가 작게(태그 칸에서). 본문·제목 #글자만 있는 n1 줄과 잠긴 노트 줄에는 없다.
    await expect(page.locator('#noteRows [data-nx-note="n2"] [data-nx-tags]')).toHaveText('태그: #교섭 #현장');
    await expect(page.locator('#noteRows [data-nx-note="n1"] [data-nx-tags]')).toHaveCount(0);
    await expect(page.locator('#noteRows [data-nx-note="n4"] [data-nx-tags]')).toHaveCount(0);
    await press(page, page.locator('#noteRows [data-note-row="n1"]'), width);
    await expect(page.locator('[data-basket-read-text]')).toContainText('#가짜태그');
    await expect(readChips(page)).toHaveCount(0);
    const add = page.locator('[data-note-meta-tags] [data-tag-add]');
    await expect(add).toHaveText('+ 태그');
    await expectTagAddBig(add);
    await press(page, add, width);
    await expect(add).toHaveAttribute('aria-expanded', 'true');
    // 지금까지 쓴 태그: 많이 쓴 순, 본문 #가짜태그·제목 #제목글자는 없고, 잠긴 노트에만 있는 #비밀태그도 없음(잠긴 노트의 #교섭도 세지 않음).
    const items = page.locator('[data-note-tag-pick] [data-tag-pick-item]');
    await expect(items).toHaveText(['#교섭2', '#현장2']);
    await press(page, items.filter({ hasText: '#교섭' }), width);
    await expect(readChips(page)).toHaveText(['#교섭']);
    await expect(items).toHaveText(['#현장2'], { timeout: 5000 });
    // 새 태그는 써서 Enter(앞의 #은 떼고), 고르기 칸은 열린 채로 이어서 고른다.
    const find = page.locator('[data-note-tag-pick] [data-tag-find]');
    await find.fill('#공항철도');
    await shot(page, `pick-${width}`);
    await expect(page.locator('[data-note-tag-pick] [data-tag-new]')).toHaveText('새 태그 #공항철도 추가');
    await find.press('Enter');
    await expect(readChips(page)).toHaveText(['#교섭', '#공항철도']);
    // 저장은 태그 칸만: 본문·제목·서식은 보내지 않는다(본문 변화 없음).
    expect(patches.map(p => [p.id, p.tags, bodyKeys(p)])).toEqual([['n1', ['교섭'], []], ['n1', ['교섭', '공항철도'], []]]);
    expect(rows.find(r => r.id === 'n1')).toMatchObject({ title: '첫 노트 #제목글자', raw_text: '오늘 정리한 글 #가짜태그' });
    await expect(page.locator('[data-basket-read-text]')).not.toContainText('#교섭');
    // 같은 태그(대소문자·# 무시)를 다시 쓰면 붙이지 않는다.
    await find.fill('교섭');
    await expect(page.locator('[data-note-tag-pick] [data-tag-new]')).toHaveCount(0);
    await page.locator('[data-note-tag-pick] [data-tag-pick-close]').click();
    await expect(page.locator('[data-note-tag-pick]')).toBeHidden();
    // 칩 이름 → [태그] 보기에서 그 태그. 다른 폴더 노트도 함께, 잠긴 노트는 빠진다. 본문 #글자는 태그 목록에 없다.
    await press(page, readChips(page).filter({ hasText: '#교섭' }), width);
    await expect(page.locator('[data-note-detail]')).toBeHidden();
    await expect(page.locator('[data-nt-tag]')).toHaveText(['#교섭3', '#현장2', '#공항철도1']);
    await expect(page.locator('[data-nt-tag="교섭"]')).toHaveAttribute('aria-pressed', 'true');
    await expect(titles(page)).toHaveText(['다른 폴더 노트', '교섭 둘째', '첫 노트 #제목글자']);
    // 두 태그를 함께 켜면 둘 다 붙은 노트만(그리고), [선택 해제]로 모두 끔 → 태그가 있는 노트 전부.
    await press(page, page.locator('[data-nt-tag="현장"]'), width);
    await shot(page, `tagview-${width}`);
    await expect(titles(page)).toHaveText(['다른 폴더 노트', '교섭 둘째']);
    await press(page, page.locator('[data-nt-tag="공항철도"]'), width);
    await expect(page.locator('#noteRows')).toContainText('선택한 태그가 모두 붙은 노트 없음');
    await press(page, page.locator('[data-nt-clear]'), width);
    await expect(page.locator('[data-nt-tag][aria-pressed="true"]')).toHaveCount(0);
    await expect(titles(page)).toHaveText(['다른 폴더 노트', '교섭 둘째', '첫 노트 #제목글자']);
    // 다른 폴더 노트에서 칩 ×로 #교섭 빼기: 태그 칸에서만 빠지고 본문은 그대로.
    await press(page, page.locator('#noteRows [data-note-row="n2"]'), width);
    await expect(readChips(page)).toHaveText(['#교섭', '#현장']);
    await press(page, page.locator('[data-note-meta-tags] [data-tag-remove="교섭"]'), width);
    await expect(readChips(page)).toHaveText(['#현장']);
    expect(patches.at(-1)).toMatchObject({ id: 'n2', tags: ['현장'] });
    expect(bodyKeys(patches.at(-1))).toEqual([]);
    expect(rows.find(r => r.id === 'n2').raw_text).toBe('본문 중간 #본문글자 이야기');
    // 수정 중에도 같은 칸: 붙이기·이름 바꾸기·빼기는 이 화면 목록만 바꾸고(편집기 글 그대로), [저장]에서 함께 저장된다.
    await press(page, page.locator('[data-note-more]'), width);
    await press(page, page.locator('#noteDocMenu [data-note-edit]'), width);
    const editAdd = page.locator('[data-note-edit-tag-chips] [data-tag-add]');
    await expect(chipsOf(page)).toHaveText(['#현장']);
    await expectTagAddBig(editAdd);
    await press(page, editAdd, width);
    await press(page, page.locator('[data-note-edit-tag-pick] [data-tag-pick-item]').filter({ hasText: '#공항철도' }), width);
    await expect(chipsOf(page)).toHaveText(['#현장', '#공항철도']);
    await expect(page.locator('[data-note-body-field]')).not.toContainText('#공항철도');
    await page.locator('[data-note-edit-tag-pick] [data-tag-pick-close]').click();
    // 본문에 #글자를 써도 태그 칩은 따라오지 않는다.
    await page.locator('[data-note-body-field] [contenteditable="true"]').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type(' #새본문글자');
    await page.waitForTimeout(400);
    await expect(chipsOf(page)).toHaveText(['#현장', '#공항철도']);
    // 칩 이름 = 이름 바꾸기(지금 이름이 채워진 작은 창).
    await press(page, page.locator('[data-note-edit-tag-chips] [data-tag-rename="현장"]'), width);
    const ask = page.locator('.kptu-ask-field');
    await expect(ask).toHaveValue('현장');
    await ask.fill('현장 방문');
    await ask.press('Enter');
    await expect(chipsOf(page)).toHaveText(['#현장_방문', '#공항철도']);
    await press(page, page.locator('[data-note-edit-tag-chips] [data-tag-remove="공항철도"]'), width);
    await expect(chipsOf(page)).toHaveText(['#현장_방문']);
    await shot(page, `edit-${width}`);
    const before = patches.length;
    await press(page, page.locator('[data-note-save]'), width);
    await expect(readChips(page)).toHaveText(['#현장_방문']);
    expect(patches.length).toBe(before + 1);
    expect(patches.at(-1).tags).toEqual(['현장_방문']);
    expect(patches.at(-1).raw_text).toBe('본문 중간 #본문글자 이야기 #새본문글자');
    expect(rows.find(r => r.id === 'n4').tags).toEqual(['교섭', '비밀태그']);
    // 다시 불러와도(서버 다시 읽기) 그대로: 태그 칸 값, 본문 #글자는 여전히 태그 아님.
    await page.evaluate(() => window.KPTURouter.go('home'));
    await page.evaluate(() => window.KPTURouter.go('basket'));
    await chooseBasketKind(page, 'note');
    await press(page, view(page, 'list'), width);
    await expect(page.locator('#noteRows [data-nx-note="n2"] [data-nx-tags]')).toHaveText('태그: #현장_방문');
    await expect(page.locator('#noteRows [data-nx-note="n1"] [data-nx-tags]')).toHaveText('태그: #교섭 #공항철도');
    await press(page, page.locator('#noteRows [data-note-row="n2"]'), width);
    await expect(readChips(page)).toHaveText(['#현장_방문']);
    await expect(page.locator('[data-basket-read-text]')).toContainText('#새본문글자');
    expect(errors).toEqual([]);
  });
}

// STAB-시험목록정리(#3492): [수정]을 누르면 편집기가 늦게 뜬다. 그 전에 [+ 태그]를 눌러도 조용히 거절되던 흔들림을, 편집기가 뜨기 전에는
// 같은 자리·크기의 '눌리지 않는 단추'로 두고 뜨면 같은 자리에서 켜는 구조로 고쳤다. 편집기 파일을 늦게 받는 상황을 만들어 지킨다.
test('고치기 화면: 편집기가 늦게 떠도 [+ 태그]는 뜰 때까지 눌리지 않고(자리·크기 그대로) 뜬 뒤에는 붙는다 (1440)', async ({ page }) => {
  await page.route(/\/app\/ed-[^/]*\.(js|mjs)/, async route => { await new Promise(done => setTimeout(done, 800)); await route.continue(); });
  const { errors } = await fixture(page, 1440);
  await press(page, view(page, 'list'), 1440);
  await press(page, page.locator('#noteRows [data-note-row="n1"]'), 1440);
  await press(page, page.locator('[data-note-more]'), 1440);
  await press(page, page.locator('#noteDocMenu [data-note-edit]'), 1440);
  const editAdd = page.locator('[data-note-edit-tag-chips] [data-tag-add]');
  await expect(editAdd).toBeVisible();
  await expect(editAdd).toBeDisabled();
  const before = await editAdd.boundingBox();
  await expect(editAdd).toBeEnabled();
  const after = await editAdd.boundingBox();
  expect([after.x, after.width, after.height].map(Math.round)).toEqual([before.x, before.width, before.height].map(Math.round)); // 크기·가로 자리는 그대로(세로 자리는 편집기 본문이 자라며 내려가는 별개 일 — PR 본문 범위 밖 발견사항)
  await press(page, editAdd, 1440);
  await press(page, page.locator('[data-note-edit-tag-pick] [data-tag-pick-item]').filter({ hasText: '#현장' }), 1440);
  await expect(page.locator('[data-note-edit-tag-chips] .note-meta-tag')).toHaveText(['#현장']);
  await expect(page.locator('[data-note-body-field]')).not.toContainText('#현장'); // V90-TG1: 태그는 본문에 쓰이지 않는다
  expect(errors).toEqual([]);
});

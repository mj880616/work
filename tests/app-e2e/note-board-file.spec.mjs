import { test, expect } from '@playwright/test';
import { openHome } from './helpers/home-entry.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';

// BOARD-파일바로(사용자 결정 2026-11-28 21:18 "보드에 파일 드래그드롭하면 … 노트 입력 화면창이 켜지고 … 내가 원하는 건 걍 그 파일이 노트에 바로
// 삽입되는 거임", 21:30 "파일 첨부 기능도 있어야 해. 첨부된 파일은 '보드에서 올린 파일'이나 '잡동사니'로 자동으로 올라가", 21:28 "복붙하더라도 실제 파일이나
// 노트가 2개 3개 되는 건 아냐"; standard-interactions.md B13).
// - 사진 아닌 파일을 끌어 놓으면 창 없이 놓은 자리에 파일 칸(종류·이름·크기). 올리는 동안 그 자리에 진행 칸, 실패하면 그 칸에 한 줄 + [다시 올리기].
// - 올리기는 기존 노트 첨부 길(basket-files)에 place=board_file만 더한다(폴더 id는 보내지 않음 — 서버가 'WORK ON+ › 보드에서 올린 파일'을 정함,
//   서버 규칙 시험은 tests/security/basket-files-board-file.test.mjs).
// - [파일] 단추 = 고르기 창(이미 올린 파일 · 맨 아래 [기기에서 업로드]). 있는 파일을 고르면 올리기 요청 없이 칸만.
// - 되돌리기 = 칸이 빠지고 새로 만든 파일 노트는 휴지통(드라이브 파일을 지우는 요청 없음). 이름·파일은 지어낸 것.
test.describe.configure({ timeout: 60000 });
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const BID = 'bfile001';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function fixture(page, width, { seed = [], failOnce = [] } = {}) {
  await page.setViewportSize({ width, height: 860 });
  const errors = [], uploads = [], created = [], deleted = [], otherCalls = [];
  page.on('pageerror', e => errors.push(e.message));
  await installViewPrefsServer(page, { note_boards: [{ id: BID, name: '파일 보드' }], note_board: BID });
  await openHome(page);
  const row = (id, title, extra = {}) => ({ id, workspace_id: 'w', kind: 'note', title, raw_text: title + '\n본문', occurred_at: '2026-10-10T01:00:00Z', created_at: '2026-10-10T01:00:00Z', updated_at: '2026-10-10T01:00:00Z', archived_at: null, ai_export_allowed: true, attachments: [], metadata: { boards: { [BID]: { x: 40, y: 600, r: 1, z: 0 } } }, ...extra });
  const rows = [row('n1', '가 노트'), ...seed.map(s => row(s.id, s.title, s))];
  const fails = new Set(failOnce);
  let n = 0;
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id'));
    if (req.method() === 'GET') return r.fulfill({ json: rows.filter(pick).slice(Number(q.get('offset') || 0)).map(x => structuredClone(x)) });
    if (req.method() === 'PATCH') { const body = req.postDataJSON(); const hit = rows.filter(pick); hit.forEach(x => Object.assign(x, structuredClone(body))); return r.fulfill({ json: hit.map(x => structuredClone(x)) }); }
    if (req.method() === 'POST') {
      const body = req.postDataJSON(); created.push(body);
      const saved = { ...row(`40000000-0000-4000-8000-0000000000${String(++n).padStart(2, '0')}`, body.title), raw_text: body.raw_text, metadata: body.metadata || {} };
      rows.push(saved); return r.fulfill({ status: 201, json: [structuredClone(saved)] });
    }
    if (req.method() === 'DELETE') { deleted.push(q.get('id')); return r.fulfill({ json: [] }); } // 휴지통(행은 서버에 남음 — 다시 실행이 되살린다)
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/functions/v1/basket-files', async r => {
    const req = r.request(), u = new URL(req.url());
    if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, body: '' });
    if (req.method() === 'GET' && u.searchParams.get('action') === 'photo') return r.fulfill({ status: 200, contentType: 'image/png', body: PNG });
    if (req.method() === 'POST' && !u.searchParams.get('action')) {
      const text = (req.postDataBuffer() || Buffer.alloc(0)).toString('utf8');
      const field = k => new RegExp(`name="${k}"\\r\\n\\r\\n([^\\r]*)`).exec(text)?.[1] ?? null;
      const name = /name="file"; filename="([^"]*)"/.exec(text)?.[1] || '';
      const mime = /name="file"; filename="[^"]*"\r\nContent-Type: ([^\r]+)/.exec(text)?.[1] || 'application/octet-stream';
      const fields = [...text.matchAll(/form-data; name="([^"]+)"/g)].map(m => m[1]);
      const up = { nid: field('note_id'), place: field('place'), name, mime, fields }; uploads.push(up);
      if (fails.has(name)) { fails.delete(name); return r.fulfill({ status: 503, json: { error: '드라이브가 잠시 답하지 않아요.', code: 'drive_unavailable' } }); }
      const hit = rows.find(x => x.id === up.nid);
      if (!hit) return r.fulfill({ status: 404, json: { code: 'note_not_found' } });
      hit.attachments = [{ drive_file_id: `df${uploads.length}`, file_name: name, mime_type: mime, size_bytes: 2048 }];
      return r.fulfill({ json: { ok: true, note_id: up.nid, attachments: hit.attachments } });
    }
    otherCalls.push(`${req.method()} ${u.search}`);
    return r.fulfill({ status: 500, json: {} });
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.fulfill({ json: [] }));
  await page.route(SB + '/rest/v1/app_record_links?**', r => { const q = new URL(r.request().url()).searchParams; return q.has('note_id') ? r.fulfill({ json: [] }) : r.fallback(); });
  await page.route(u => u.origin === SB && ['/rest/v1/app_note_board_links', '/rest/v1/app_note_board_texts'].includes(u.pathname), r => r.fulfill({ json: [] }));
  await page.context().route('https://drive.google.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>drive</p>' }));
  await openBoard(page, rows.filter(x => x.metadata?.boards?.[BID]).length);
  return { errors, uploads, created, deleted, rows, otherCalls };
}
async function openBoard(page, count) {
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(count);
}
// 지어낸 파일들을 판 위 한 자리에 끌어 놓기(dragenter → dragover → drop, 실제 브라우저 순서).
async function dropFiles(page, list, at) {
  await page.evaluate(({ list, at }) => {
    const dt = new DataTransfer();
    for (const [name, type, b64] of list) dt.items.add(new File([b64 ? Uint8Array.from(atob(b64), c => c.charCodeAt(0)) : `지어낸 ${name} 내용`], name, { type }));
    const el = document.querySelector('[data-nb-scroll]'), r = el.getBoundingClientRect();
    const init = { dataTransfer: dt, clientX: r.left + at.x, clientY: r.top + at.y, bubbles: true, cancelable: true };
    for (const kind of ['dragenter', 'dragover', 'drop']) el.dispatchEvent(new DragEvent(kind, init));
  }, { list, at });
}
const fileCards = page => page.locator('[data-nb-card].nb-card-file');
const fileCard = (page, name) => fileCards(page).filter({ has: page.locator('.nb-file-name', { hasText: name }) });
const placeOf = (rows, id) => rows.find(r => r.id === id)?.metadata?.boards?.[BID];
const undoBtn = page => page.locator('.kptu-notice-undo').filter({ hasText: '되돌리기' });
const noOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
// 새 노트 쓰기 창·'여기 놓으면 새 노트' 표시가 뜨지 않았나.
async function noWriter(page) {
  await expect(page.locator('[data-nx-file-drop]:visible')).toHaveCount(0);
  await expect(page.locator('[data-edw-attach]:visible')).toHaveCount(0);
  await expect(page.locator('[data-note-detail]')).toBeHidden();
}

test('PC: PDF·한글 파일 끌어 놓기 → 노트 쓰기 창 없이 놓은 자리에 파일 칸 둘(나란히), place=board_file·폴더 id 없음, 새로고침 뒤에도 (1280)', async ({ page }) => {
  const { errors, uploads, created, rows } = await fixture(page, 1280);
  await dropFiles(page, [['교섭 자료.pdf', 'application/pdf'], ['가상지부 안내.hwp', 'application/x-hwp']], { x: 420, y: 260 });
  await expect(fileCards(page)).toHaveCount(2);
  await noWriter(page);
  await expect(page.locator('[data-nb-pend]')).toHaveCount(0); // 다 올리면 진행 칸은 사라지고 그 자리에 파일 칸
  // 칸 안: 종류 표시·이름·크기.
  const pdf = fileCard(page, '교섭 자료.pdf'), hwp = fileCard(page, '가상지부 안내.hwp');
  // S87-09 A안: 종류 글자·크기 줄 대신 종류 색 아이콘 + 이름만.
  await expect(pdf.locator('.nb-file')).toHaveAttribute('data-kind', 'pdf');
  await expect(hwp.locator('.nb-file')).toHaveAttribute('data-kind', 'hwp');
  await expect(pdf.locator('.nb-ic')).toBeVisible();
  // 파일 하나뿐인 노트(제목 = 파일 이름, 본문 없음)를 만들고 그 노트 첨부로 올렸다 — 기존 노트 첨부 길 + place=board_file, 폴더 id 없음.
  expect(created.map(c => [c.title, c.raw_text, c.kind])).toEqual([['교섭 자료.pdf', '', 'note'], ['가상지부 안내.hwp', '', 'note']]);
  expect(uploads.map(u => [u.name, u.place])).toEqual([['교섭 자료.pdf', 'board_file'], ['가상지부 안내.hwp', 'board_file']]);
  for (const u of uploads) expect([...new Set(u.fields)].sort(), JSON.stringify(u.fields)).toEqual(['file', 'note_id', 'place']);
  // 놓은 자리 근처에 가로로 나란히(같은 높이, 둘째가 오른쪽), 파일 칸 크기.
  const a = placeOf(rows, uploads[0].nid), b = placeOf(rows, uploads[1].nid);
  expect(a).toMatchObject({ w: 220, h: 56 });
  expect(b.y).toBe(a.y); expect(b.x).toBeGreaterThan(a.x + 200);
  const pb = await pdf.boundingBox(), hb = await hwp.boundingBox();
  expect(hb.x).toBeGreaterThan(pb.x + pb.width - 1);
  // 새로 불러와도 파일 칸.
  await page.reload();
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, { timeout: 20000 });
  await page.waitForFunction(() => window.KPTURouter?.go);
  await openBoard(page, 3);
  await expect(fileCards(page)).toHaveCount(2);
  // 두 번 누름 = 보드 위에서 파일 열기(노트 화면으로 가지 않음, 공용 파일 열기 — PDF는 드라이브 보기 새 탭).
  const popup = page.waitForEvent('popup');
  await fileCard(page, '교섭 자료.pdf').locator('.nb-open').dblclick();
  expect((await popup).url()).toContain('df1');
  await expect(page.locator('[data-note-detail]')).toBeHidden();
  expect(errors).toEqual([]);
});

test('PC: 사진과 파일을 함께 놓으면 사진은 지금처럼 사진 칸, 파일은 파일 칸 · Ctrl+C/V 해도 파일·노트는 하나 (1280)', async ({ page }) => {
  const { errors, uploads, created } = await fixture(page, 1280);
  await dropFiles(page, [['회의 사진.png', 'image/png', PNG.toString('base64')], ['결과 정리.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']], { x: 400, y: 240 });
  await expect(fileCards(page)).toHaveCount(1);
  await expect(page.locator('[data-nb-card].nb-card-photo')).toHaveCount(1);
  await noWriter(page);
  expect(uploads.map(u => u.place).sort()).toEqual(['board', 'board_file']);
  expect(uploads.find(u => u.place === 'board_file').name).toBe('결과 정리.xlsx');
  // 파일 칸 복사 → 붙여넣기: 새로 올리거나 노트를 만들지 않는다(같은 노트를 가리키는 칸).
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await fileCard(page, '결과 정리.xlsx').locator('.nb-open').click();
  await expect(fileCard(page, '결과 정리.xlsx')).toHaveClass(/nb-sel/);
  const before = [uploads.length, created.length];
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await page.waitForTimeout(400);
  expect([uploads.length, created.length]).toEqual(before);
  await expect(fileCard(page, '결과 정리.xlsx')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('PC: 올리기가 실패하면 그 자리 칸에 까닭 한 줄 + [다시 올리기] → 누르면 파일 칸, 빈 노트는 지움 (1280)', async ({ page }) => {
  const { errors, uploads, deleted } = await fixture(page, 1280, { failOnce: ['잘 안 되는 자료.pdf'] });
  await dropFiles(page, [['잘 안 되는 자료.pdf', 'application/pdf']], { x: 380, y: 220 });
  const pend = page.locator('[data-nb-pend].nb-pend-fail');
  await expect(pend).toHaveCount(1);
  await expect(pend.locator('[data-nb-pend-note]')).toHaveText('드라이브가 잠시 답하지 않아요.');
  await expect(fileCards(page)).toHaveCount(0);
  expect(deleted).toHaveLength(1); // 첨부 없는 빈 노트만 지움
  await noWriter(page);
  await pend.locator('[data-nb-pend-retry]').click();
  await expect(fileCard(page, '잘 안 되는 자료.pdf')).toHaveCount(1);
  await expect(page.locator('[data-nb-pend]')).toHaveCount(0);
  expect(uploads.map(u => u.place)).toEqual(['board_file', 'board_file']);
  expect(errors).toEqual([]);
});

test('PC: 넣은 뒤 Ctrl+Z = 칸이 빠지고 파일 노트는 휴지통(드라이브 파일 지우기 요청 없음), Ctrl+Y = 다시 (1280)', async ({ page }) => {
  const { errors, deleted, uploads, otherCalls } = await fixture(page, 1280);
  const rpcs = [];
  await page.route(u => u.origin === SB && u.pathname.startsWith('/rest/v1/rpc/'), r => { rpcs.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]); return r.fulfill({ json: { ok: true } }); });
  await dropFiles(page, [['되돌릴 자료.pdf', 'application/pdf']], { x: 380, y: 220 });
  await expect(fileCards(page)).toHaveCount(1);
  await expect(undoBtn(page)).toBeVisible();
  await page.locator('[data-nb-scroll]').click({ position: { x: 120, y: 60 } }); // 빈 판 누르기 — 왼쪽 위는 세로 막대(BOARD-세로막대)
  await page.keyboard.press('Control+z');
  await expect(fileCards(page)).toHaveCount(0);
  await expect.poll(() => deleted).toEqual([`eq.${uploads[0].nid}`]);
  expect(otherCalls).toEqual([]); // basket-files에 지우기·옮기기 요청이 가지 않았다(파일은 드라이브에 그대로)
  // 다시 실행 = 휴지통에서 되살려 빼기 전 그 자리로.
  await page.keyboard.press('Control+y');
  await expect(fileCard(page, '되돌릴 자료.pdf')).toHaveCount(1);
  expect(rpcs).toEqual([['/rest/v1/rpc/app_trash_restore', { p_kind: 'note', p_id: uploads[0].nid }]]);
  expect(uploads).toHaveLength(1); // 다시 올리지 않는다
  expect(errors).toEqual([]);
});

test('PC: [파일] 단추 → 고르기 창(이미 올린 파일) → 고르면 올리기 요청 없이 칸만 · [기기에서 업로드] (1280)', async ({ page }) => {
  const seed = [{ id: '50000000-0000-4000-8000-000000000001', title: '지난 자료.pdf', raw_text: '', attachments: [{ drive_file_id: 'old1', file_name: '지난 자료.pdf', mime_type: 'application/pdf', size_bytes: 5120 }], metadata: {}, updated_at: '2026-11-01T01:00:00Z' }];
  const { errors, uploads, created, rows } = await fixture(page, 1280, { seed });
  const btn = page.locator('[data-nb-add-file]');
  await expect(btn).toBeVisible();
  await expect(btn).toHaveAccessibleName('파일 넣기');
  await btn.click();
  const picker = page.locator('#nbFilePicker');
  await expect(picker).toBeVisible();
  const item = picker.locator('.lu-move-item', { hasText: '지난 자료.pdf' });
  await expect(item).toBeVisible();
  await expect(picker.locator('[data-lu-move-device]')).toHaveText('기기에서 업로드');
  await item.click();
  await picker.locator('[data-lu-move-done]').click();
  await expect(fileCard(page, '지난 자료.pdf')).toHaveCount(1);
  expect(uploads).toEqual([]); expect(created).toEqual([]);
  await expect.poll(() => placeOf(rows, seed[0].id)).toMatchObject({ w: 220, h: 56 });
  // 이미 이 보드에 있으면 고를 수 없다.
  await btn.click();
  await expect(picker.locator('.lu-move-item', { hasText: '지난 자료.pdf' })).toHaveAttribute('aria-disabled', 'true');
  // [기기에서 업로드] → 기기 파일 고르기 → 파일 칸(끌어 놓기와 같은 길).
  const chooser = page.waitForEvent('filechooser');
  await picker.locator('[data-lu-move-device]').click();
  await (await chooser).setFiles({ name: '새 자료.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from('지어낸 문서') });
  await expect(fileCard(page, '새 자료.docx')).toHaveCount(1);
  await expect(picker).toBeHidden();
  expect(uploads.map(u => [u.name, u.place])).toEqual([['새 자료.docx', 'board_file']]);
  expect(errors).toEqual([]);
});

test('폰: 도구 줄 [파일] → [기기에서 업로드] → 파일 칸, 가로 넘침 없음 (412)', async ({ page }) => {
  const { errors, uploads } = await fixture(page, 412);
  const btn = page.locator('[data-nb-add-file]');
  await expect(btn).toBeVisible();
  await btn.click();
  const picker = page.locator('#nbFilePicker');
  await expect(picker).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await picker.locator('[data-lu-move-device]').click();
  await (await chooser).setFiles({ name: '폰 자료.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 지어낸') });
  await expect(fileCard(page, '폰 자료.pdf')).toHaveCount(1);
  expect(uploads.map(u => u.place)).toEqual(['board_file']);
  expect(await noOverflow(page)).toBe(true);
  expect(errors).toEqual([]);
});

// BOARD-파일바로 글자 대비: 카드 안 보조 글자(크기·잠금 표시)와 이름 글자는 카드 바탕(--nb-paper) 위에서 테마 10개 × 밝은/어두운 모드 모두 4.5:1 이상.
// 카드 바탕 8색(data-tone 0~7) + 색 없음을 모두 본다.
test('파일 칸 글자 대비: 테마 10개 × 밝은·어두운 × 보드 바탕 위, 이름 글자·아이콘 모두 4.5:1 이상 (1280)', async ({ page }) => {
  const { THEMES } = await import('./helpers/theme-list.mjs');
  await fixture(page, 1280);
  await dropFiles(page, [['교섭 자료.pdf', 'application/pdf']], { x: 420, y: 260 });
  await expect(fileCards(page)).toHaveCount(1);
  const lum = c => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const bad = [];
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const theme of THEMES) {
      await page.evaluate(t => { document.documentElement.dataset.theme = t; }, theme);
      for (const tone of ['']) { // S87-09 A안: 카드는 바탕·색 칸이 없다(보드 바탕 위에 바로)
        const got = await fileCards(page).first().evaluate((el, tone) => {
          if (tone) el.dataset.tone = tone; else delete el.dataset.tone;
          const cs = s => getComputedStyle(el.querySelector(s));
          // S87-09 A안: 카드는 바탕이 없다 — 글자·아이콘 색을 카드 뒤 보드 바탕(가장 가까운 칠한 조상)과 견준다.
          let bgEl = el, bg = 'rgba(0, 0, 0, 0)';
          while (bgEl && /rgba\(.*, 0\)$|transparent/.test(bg)) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
          return { bg, name: cs('.nb-file-name').color, meta: cs('.nb-ic').color };
        }, tone);
        for (const k of ['name', 'meta']) { const r = ratio(got.bg, got[k]); if (r < 4.5) bad.push(`${scheme}/${theme}/tone${tone || '-'}/${k} ${r.toFixed(2)}`); }
      }
    }
  }
  expect(bad).toEqual([]);
});

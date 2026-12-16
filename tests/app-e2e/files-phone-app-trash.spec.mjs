import { test, expect } from '@playwright/test';
import { start, openFiles } from './helpers/files-server.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
import { openRowMenuOn } from './helpers/finger.mjs'; // S73-137: 손가락 기기는 줄 ⋯, 마우스 기기는 그 줄 우클릭(C11)
// PHONE-폴더휴지통(사용자 결정 2026-11-30 시안 ①②③, 폰 앱 0.5.35+): 이 폰 폴더 [삭제] = 폴더째 앱 휴지통.
// ① 폴더 [삭제] → 확인 한 번 → 나무에서 바로 사라짐 + 알림 "'이름' 폴더를 휴지통으로 · 30일 뒤 비움 [되돌리기]"(누르면 원래 자리로).
// ② 이 폰 상자 맨 아래 '휴지통 n'(비어 있으면 줄 없음, 화면 열 때 줄 수가 바뀌지 않음) → 목록: 이름 + 흐린 둘째 줄 '원래 자리 · n개 · n일 남음' + [복구] + ⋯.
// ③ ⋯ [원래 자리로 복구]·[영구 삭제](확인 한 번), 머리 [모두 비우기](확인 한 번). 파일 하나 [삭제]는 그대로 안드로이드 휴지통(op trash).
// 폰 앱 다리는 가짜(이름은 모두 가짜). 다리에 간 글을 적어 두고 확인한다.
const KEY = 'abcdefghijklmnopqrstuvwxyzABCDEF';
const UA = v => `Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/${v}`;
const root = page => page.locator('#filesRoot');
const tree = page => root(page).locator('[data-fx-tree]');
const at = Date.parse('2026-11-20T00:00:00Z');
const T0 = 1764000000000;

async function phoneApp(page, { trash = [], filetrash = false } = {}) {
  const st = {
    ops: [], lists: 0,
    fs: { '': [{ p: '가짜모음', n: '가짜모음', d: true, s: 0, m: at }, { p: '가짜.txt', n: '가짜.txt', d: false, s: 10, m: at, t: 'text/plain' }],
      '가짜모음': [{ p: '가짜모음/가.txt', n: '가.txt', d: false, s: 1, m: at, t: 'text/plain' }, { p: '가짜모음/나.txt', n: '나.txt', d: false, s: 1, m: at, t: 'text/plain' }] },
    trash: trash.map(x => ({ ...x })), seq: 0,
  };
  if (filetrash) st.fs[''].push({ p: '가짜 문서.hwp', n: '가짜 문서.hwp', d: false, s: 20, m: at, t: 'application/x-hwp' });
  const listMsg = () => `pfiles:trash:${JSON.stringify({ days: 30, items: st.trash.map(x => ({ id: x.id, n: x.n, from: x.from, at: x.at, c: x.c, left: x.left })) })}`;
  await page.exposeFunction('__pfilesWrite', text => {
    if (text === 'pfiles:trash') { st.lists++; return listMsg(); }
    st.ops.push(text);
    const o = JSON.parse(text.slice('pfiles:op:'.length));
    const done = v => `pfiles:done:${JSON.stringify({ op: o.op, ...v })}`;
    if (o.op === 'trash') {
      // PF2(0.5.50+ filetrash): 사진·동영상·음악이 아닌 파일(문서·한글, 폰 색인에 없는 파일)은 앱 휴지통 칸으로 — 답에 ids.
      const ids = [];
      for (const p of o.paths) {
        const row = st.fs[''].find(x => x.p === p && !x.d);
        if (!row || !filetrash || /^(image|video|audio)\//.test(row.t || '')) continue;
        const id = `${T0 + (++st.seq)}-0f1e2d3c`;
        st.trash.unshift({ id, n: row.n, from: '', at: T0, c: 1, left: 30, file: row });
        ids.push(id);
      }
      const gone = new Set(o.paths); st.fs[''] = st.fs[''].filter(x => !gone.has(x.p));
      return done({ ok: true, count: o.paths.length, ...(ids.length ? { ids } : {}) });
    }
    if (o.op === 'apptrash') {
      const ids = [];
      for (const p of o.paths) {
        const row = st.fs[''].find(x => x.p === p && x.d);
        if (!row) continue;
        const id = `${T0 + (++st.seq)}-0a1b2c3d`;
        st.trash.unshift({ id, n: row.n, from: '', at: T0, c: (st.fs[p] || []).length, left: 30, kids: st.fs[p] || [] });
        st.fs[''] = st.fs[''].filter(x => x !== row); delete st.fs[p];
        ids.push(id);
      }
      return done({ ok: ids.length > 0, count: ids.length, ids });
    }
    if (o.op === 'restore') {
      let path = '';
      for (const id of o.ids) {
        const it = st.trash.find(x => x.id === id);
        if (!it) continue;
        let name = it.n; for (let i = 2; st.fs[''].some(x => x.n === name); i++) name = `${it.n} (${i})`;
        if (it.file) st.fs[''].push({ ...it.file, p: name, n: name });
        else { st.fs[''].unshift({ p: name, n: name, d: true, s: 0, m: at }); st.fs[name] = it.kids.map(k => ({ ...k, p: `${name}/${k.n}` })); }
        st.trash = st.trash.filter(x => x !== it); path = name;
      }
      return done({ ok: !!path, count: path ? 1 : 0, ...(path ? { path } : {}) });
    }
    if (o.op === 'purge') {
      const n = o.all ? st.trash.length : st.trash.filter(x => o.ids.includes(x.id)).length;
      st.trash = o.all ? [] : st.trash.filter(x => !o.ids.includes(x.id));
      return done({ ok: n > 0 || o.all === true, count: n });
    }
    return done({ ok: false, error: 'bad' });
  });
  await page.addInitScript(({ key, filetrash }) => {
    const listeners = [];
    const tell = () => setTimeout(() => listeners.forEach(fn => fn({ data: `pfiles:state:${JSON.stringify({ v: 2, write: true, del: true, mv: true, rmdir: true, page: true, apptrash: true, ...(filetrash ? { filetrash: true } : {}), can: true, all: true, key })}` })), 0);
    window.KPTUAppShell = {
      postMessage(m) {
        if (m === 'pfiles:hello') tell();
        if (/^pfiles:op:/.test(m) || m === 'pfiles:trash') window.__pfilesWrite(String(m)).then(reply => listeners.forEach(fn => fn({ data: reply })));
      },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    };
  }, { key: KEY, filetrash });
  await page.route('**/__phone/**', r => {
    const u = new URL(r.request().url());
    if (!u.pathname.endsWith('/files/list')) return r.fulfill({ status: 404, json: { error: 'not_found' } });
    const dir = u.searchParams.get('dir') || '';
    if (!(dir in st.fs)) return r.fulfill({ status: 404, json: { error: 'not_found' } });
    const all = st.fs[dir], folders = all.filter(x => x.d).length;
    return r.fulfill({ json: { dir, items: all, more: false, next: null, total: all.length, folders, files: all.length - folders, images: 0 } });
  });
  return st;
}
const ops = (st, op) => st.ops.filter(o => o.includes(`"op":"${op}"`)).map(o => JSON.parse(o.slice('pfiles:op:'.length)));
const folderRow = page => tree(page).locator('[data-fx-fold="ph:가짜모음"]');
const trashRow = page => tree(page).locator('[data-fx-phone-trash]');
const sheet = page => page.locator('[data-fx-trash-sheet]');

async function openPhone(page, width, opts) {
  const { errors } = await start(page, width);
  const st = await phoneApp(page, opts);
  await installViewPrefsServer(page);
  await page.reload();
  await openFiles(page, width);
  await expect(tree(page).locator('[data-fx-box="ph"]')).toBeVisible();
  await expect(folderRow(page)).toBeVisible();
  return { errors, st };
}
async function deleteFolder(page) {
  await openRowMenuOn(folderRow(page).first(), '[data-fx-tmenu]');
  await page.locator('#rowMenu').getByRole('button', { name: '삭제', exact: true }).click();
  const ask = page.locator('.kptu-ask');
  await expect(ask).toContainText("'가짜모음' 폴더를 삭제할까요?");
  await ask.getByRole('button', { name: '삭제' }).click();
}

for (const [label, width, vp] of [['폰 412', 412, { width: 412, height: 915 }], ['PC 1280', 1280, { width: 1280, height: 900 }]]) {
  test.describe(`${label} · 0.5.35 앱 폴더째 휴지통`, () => {
    test.use({ viewport: vp, userAgent: UA('0.5.35'), ...(width < 800 ? { hasTouch: true, isMobile: true } : {}) });

    test('폴더 [삭제] → 나무에서 사라짐 · 알림 [되돌리기] → 원래 자리 · 휴지통 줄은 비면 없음', async ({ page }) => {
      test.setTimeout(120000);
      const { errors, st } = await openPhone(page, width);
      await expect(trashRow(page)).toHaveCount(0);
      await deleteFolder(page);
      const notice = page.locator('#kptuNotice');
      await expect(notice).toContainText("'가짜모음' 폴더를 휴지통으로 · 30일 뒤 비움");
      await expect(folderRow(page)).toHaveCount(0);
      await expect(trashRow(page)).toContainText('휴지통');
      await expect(trashRow(page)).toContainText('1');
      // 폴더째 한 번(안 파일을 읽어 하나씩 보내지 않는다).
      expect(ops(st, 'apptrash')).toEqual([{ op: 'apptrash', paths: ['가짜모음'], confirm: true }]);
      expect(ops(st, 'trash')).toEqual([]);
      expect(ops(st, 'rmdir')).toEqual([]);
      await notice.getByRole('button', { name: '되돌리기' }).click();
      await expect(folderRow(page)).toBeVisible();
      await expect(trashRow(page)).toHaveCount(0);
      expect(ops(st, 'restore')).toHaveLength(1);
      expect(errors).toEqual([]);
    });

    test('휴지통 목록: 둘째 줄(원래 자리·개수·남은 날) · [복구] · ⋯ [영구 삭제] 확인 한 번 · 모두 비우기', async ({ page }) => {
      test.setTimeout(120000);
      const old = [{ id: `${T0 - 5}-11111111`, n: '가짜옛폴더', from: 'Download/가짜', at: T0 - 5, c: 7, left: 3 }];
      const { errors, st } = await openPhone(page, width, { trash: old });
      await expect(trashRow(page)).toContainText('1');
      await deleteFolder(page);
      await expect(trashRow(page)).toContainText('2');
      await trashRow(page).click();
      const rows = sheet(page).locator('.fx-ptr-row');
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText('가짜모음');
      await expect(rows.nth(0).locator('[data-fx-ptr-sub]')).toHaveText('맨 위 · 2개 · 30일 남음');
      await expect(rows.nth(1).locator('[data-fx-ptr-sub]')).toHaveText('Download › 가짜 · 7개 · 3일 남음');
      // [복구] = 원래 자리로.
      await rows.nth(0).getByRole('button', { name: '복구', exact: true }).click();
      await expect(page.locator('#kptuNotice')).toContainText('원래 자리로 복구했어요');
      await expect(rows).toHaveCount(1);
      await expect(folderRow(page)).toHaveCount(1);
      // ⋯ [영구 삭제] → 확인 한 번 → 휴지통 칸 id만 보낸다.
      await rows.nth(0).locator('[data-ptr-more]').click();
      const menu = sheet(page).getByRole('menu');
      await expect(menu.getByRole('menuitem', { name: '원래 자리로 복구' })).toBeVisible();
      await menu.getByRole('menuitem', { name: '영구 삭제' }).click();
      const ask = page.locator('.kptu-ask');
      await expect(ask).toContainText('되돌릴 수 없어요');
      await ask.getByRole('button', { name: '영구 삭제' }).click();
      await expect(sheet(page)).toContainText('휴지통이 비어 있어요');
      expect(ops(st, 'purge')).toEqual([{ op: 'purge', ids: [old[0].id], confirm: true }]);
      // 모두 비우기: 다시 하나 넣고 → 확인 한 번 → all.
      await sheet(page).locator('[data-fx-trash-close]').click();
      await deleteFolder(page);
      await trashRow(page).click();
      await sheet(page).getByRole('button', { name: '모두 비우기' }).click();
      await page.locator('.kptu-ask').getByRole('button', { name: '모두 비우기' }).click();
      await expect(sheet(page)).toContainText('휴지통이 비어 있어요');
      expect(ops(st, 'purge').at(-1)).toEqual({ op: 'purge', all: true, confirm: true });
      await sheet(page).locator('[data-fx-trash-close]').click();
      await expect(trashRow(page)).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test('화면 열 때 휴지통 줄이 처음부터(늦게 끼어들지 않음) · 파일 하나 [삭제]는 안드로이드 휴지통 그대로', async ({ page }) => {
      test.setTimeout(120000);
      await page.addInitScript(() => {
        window.__phBoxRows = [];
        const note = () => { const b = document.querySelector('#filesRoot [data-fx-tree] [data-fx-box="ph"]'); if (!b) return; const n = b.querySelectorAll('.ft-row').length; if (window.__phBoxRows.at(-1) !== n) window.__phBoxRows.push(n); };
        new MutationObserver(note).observe(document, { subtree: true, childList: true });
      });
      const trash = [{ id: `${T0}-22222222`, n: '가짜휴지', from: '', at: T0, c: 1, left: 30 }];
      const { errors, st } = await openPhone(page, width, { trash });
      await expect(trashRow(page)).toContainText('1');
      const seen = (await page.evaluate(() => window.__phBoxRows)).filter(n => n > 0); // 0 = 읽는 동안 회색 빈 줄
      expect(seen, '이 폰 상자 줄 수가 처음 그린 뒤 바뀌지 않음').toHaveLength(1);
      if (width < 800) await tree(page).locator('[data-fx-tmenu="ph:가짜.txt"]').click();
      else { // PC 나무는 폴더만: 이 폰 맨 위를 칸에 열고 그 줄 우클릭.
        await tree(page).locator('[data-fx-go="ph"][data-fx-id=""]').first().click();
        await root(page).locator('[data-fx-row="ph:가짜.txt"]').first().click({ button: 'right' });
      }
      await page.locator('#rowMenu').getByRole('button', { name: '삭제', exact: true }).click();
      await page.locator('.kptu-ask').getByRole('button', { name: '휴지통으로' }).click();
      await expect(page.locator('#kptuNotice')).toContainText('휴지통');
      expect(ops(st, 'trash')).toEqual([{ op: 'trash', paths: ['가짜.txt'], confirm: true }]);
      expect(ops(st, 'apptrash')).toEqual([]);
      expect(errors).toEqual([]);
    });
  });
}

// PF2(요청 #4196, 폰 앱 0.5.50+): 이 폰 목록에 보이는 한글(.hwp) 파일 ⋮ → [삭제] → 휴지통으로 = 앱 휴지통(폰 색인에 없어도 간다).
// 묻는 글은 가는 곳을 사실대로(사진·동영상·음악은 폰 휴지통, 나머지는 이 폰 › 휴지통), 끝나면 휴지통 줄에 바로 보이고 [되돌리기]로 원래 자리.
for (const [label, width, vp] of [['폰 412', 412, { width: 412, height: 915 }], ['PC 1280', 1280, { width: 1280, height: 900 }]]) {
  test.describe(`${label} · 0.5.50 앱 문서 파일 휴지통`, () => {
    test.use({ viewport: vp, userAgent: UA('0.5.50'), ...(width < 800 ? { hasTouch: true, isMobile: true } : {}) });

    test('한글 파일 [삭제] → 이 폰 휴지통 · 알림 [되돌리기] → 원래 자리', async ({ page }) => {
      test.setTimeout(120000);
      const { errors, st } = await openPhone(page, width, { filetrash: true });
      await expect(trashRow(page)).toHaveCount(0);
      const fileRow = () => width < 800 ? tree(page).locator('[data-fx-tmenu="ph:가짜 문서.hwp"]') : root(page).locator('[data-fx-row="ph:가짜 문서.hwp"]').first();
      if (width < 800) await fileRow().click();
      else {
        await tree(page).locator('[data-fx-go="ph"][data-fx-id=""]').first().click();
        await fileRow().click({ button: 'right' });
      }
      await page.locator('#rowMenu').getByRole('button', { name: '삭제', exact: true }).click();
      const ask = page.locator('.kptu-ask');
      await expect(ask).toContainText("'가짜 문서.hwp'을(를) 휴지통으로 보낼까요?");
      await expect(ask).toContainText('이 폰 › 휴지통');
      await expect(ask).not.toContainText('내 파일 앱');
      await ask.getByRole('button', { name: '휴지통으로' }).click();
      const notice = page.locator('#kptuNotice');
      await expect(notice).toContainText('휴지통');
      await expect(notice).not.toContainText('폰이 아직 모르는');
      expect(ops(st, 'trash')).toEqual([{ op: 'trash', paths: ['가짜 문서.hwp'], confirm: true }]);
      await expect(trashRow(page)).toContainText('1');
      await notice.getByRole('button', { name: '되돌리기' }).click();
      await expect(trashRow(page)).toHaveCount(0);
      expect(ops(st, 'restore')).toEqual([{ op: 'restore', ids: [`${T0 + 1}-0f1e2d3c`], confirm: true }]);
      expect(st.fs[''].some(x => x.p === '가짜 문서.hwp')).toBe(true);
      expect(errors).toEqual([]);
    });
  });
}

// 검증 판정 남은 문제(2026-11-30): 휴지통 목록의 [복구]·⋯·[모두 비우기]가 폰 412에서 28×15px·11px로 작고 큰 줄 단계에서도 그대로였다.
// 고친 뒤: ⋯는 폴더 줄 공용 ⋯(.ft-dots), 글자 단추는 폴더 줄 글자(--ft-font)를 따른다. 누르는 범위(단추 가운데에서 위아래·좌우 22px)가 그 단추로 잡혀야 한다.
test.describe('폰 412 · 휴지통 목록 단추 크기', () => {
  test.use({ viewport: { width: 412, height: 915 }, userAgent: UA('0.5.35'), hasTouch: true, isMobile: true });
  test('[복구]·⋯·[모두 비우기] 누르는 범위 44px 이상 · 글자는 줄 크기 단계를 따라 커짐', async ({ page }) => {
    test.setTimeout(120000);
    const trash = [{ id: `${T0}-33333333`, n: '가짜크기', from: '', at: T0, c: 1, left: 30 }];
    const { errors } = await openPhone(page, 412, { trash });
    await trashRow(page).click();
    const row = sheet(page).locator('.fx-ptr-row').first();
    await expect(row).toBeVisible();
    const sel = { restore: '.fx-ptr-row [data-ptr-restore]', more: '.fx-ptr-row [data-ptr-more]', empty: '[data-ptr-empty]' };
    const measure = () => page.evaluate(sel => {
      const out = {};
      for (const [k, s] of Object.entries(sel)) {
        const b = document.querySelector(`[data-fx-trash-sheet] ${s}`);
        const r = b.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        const hit = (x, y) => { const el = document.elementFromPoint(x, y); return !!el && (el === b || b.contains(el)); };
        out[k] = { font: parseFloat(getComputedStyle(b).fontSize), h: r.height, reach: hit(cx, cy - 21) && hit(cx, cy + 21) && hit(cx - 21, cy) && hit(cx + 21, cy), dots: b.classList.contains('ft-dots') };
      }
      return out;
    }, sel);
    const m = await measure();
    for (const k of Object.keys(sel)) expect(m[k].reach, `${k} 누르는 범위 44px`).toBe(true);
    expect(m.more.dots, '⋯는 폴더 줄 공용 ⋯').toBe(true);
    const ftFont = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ft-font')));
    expect(m.restore.font).toBe(ftFont);
    expect(m.empty.font).toBe(ftFont);
    expect(m.restore.font).toBeGreaterThanOrEqual(13);
    await page.evaluate(() => { document.documentElement.dataset.rowSize = 'l'; });
    const big = await measure();
    expect(big.restore.font, '큰 줄 단계에서 글자가 커짐').toBeGreaterThan(m.restore.font);
    expect(big.empty.font).toBeGreaterThan(m.empty.font);
    for (const k of Object.keys(sel)) expect(big[k].reach).toBe(true);
    expect(errors).toEqual([]);
  });
});

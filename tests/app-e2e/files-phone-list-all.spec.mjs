import { test, expect } from '@playwright/test';
import { start, openFiles, phoneFolder, treeGo } from './helpers/files-server.mjs';
import { installViewPrefsServer } from './helpers/view-prefs-server.mjs';
// FILES-폰목록전부(사용자 신고: [파일] › 이 폰 › 카메라 폴더에 사진이 훨씬 많은데 3천 개만 센다).
// 원인(사실): 폰 앱이 한 폴더 목록을 앞 3000줄만 주고 more=true만 붙였고, 화면은 more를 버리고 받은 줄 수를 장수로 셌다.
// 0.5.34+ 앱 흉내: 목록을 쪽(offset·limit)으로 주고 전체 개수(folders·files·images)를 붙인다. 옛 앱 흉내: offset을 모르고(400) 앞 3000줄 + more.
// 확인: 머리 숫자는 처음부터 전체(14410, 숫자가 3000 → 14410으로 바뀌지 않음) · 처음 쪽만 그림 · 굴리면 다음 쪽 · 끝까지 14410줄,
//       폴더째 삭제가 안 받은 줄까지 휴지통으로 보냄(앱 다리 기록), 옛 앱은 '3000+'와 새 앱 안내 한 줄. 파일 이름은 모두 가짜.
const KEY = 'abcdefghijklmnopqrstuvwxyzABCDEF';
const UA = v => `Mozilla/5.0 (Linux; Android 14; wv) AppleWebKit/537.36 Chrome/141.0 Mobile Safari/537.36 KPTUAndroid/${v}`;
const APK = v => `https://github.com/workonplus/work/releases/download/phone-app-v${v}/web2-phone-${v}.apk`;
const root = page => page.locator('#filesRoot');
const tree = page => root(page).locator('[data-fx-tree]');
const at = Date.parse('2026-10-05T00:00:00Z');
const camera = n => Array.from({ length: n }, (_, i) => ({ p: `DCIM/Camera/가짜_${String(i).padStart(5, '0')}.jpg`, n: `가짜_${String(i).padStart(5, '0')}.jpg`, d: false, s: 1000, m: at + i, t: 'image/jpeg' }));

async function phoneApp(page, { paged = true, n = 14410 } = {}) {
  const st = { reads: [], ops: [], fs: { '': [{ p: 'DCIM', n: 'DCIM', d: true, s: 0, m: at }], DCIM: [{ p: 'DCIM/Camera', n: 'Camera', d: true, s: 0, m: at }], 'DCIM/Camera': camera(n) } };
  await page.exposeFunction('__pfilesWrite', text => {
    st.ops.push(text);
    const o = JSON.parse(text.slice('pfiles:op:'.length));
    if (o.op === 'trash') { const gone = new Set(o.paths); st.fs['DCIM/Camera'] = st.fs['DCIM/Camera'].filter(x => !gone.has(x.p)); return `pfiles:done:${JSON.stringify({ ok: true, op: 'trash', count: o.paths.length })}`; }
    if (o.op === 'rmdir') { const empty = !st.fs['DCIM/Camera'].length; if (empty) { delete st.fs['DCIM/Camera']; st.fs.DCIM = []; } return `pfiles:done:${JSON.stringify({ ok: empty, op: 'rmdir', count: empty ? 1 : 0 })}`; }
    return `pfiles:done:${JSON.stringify({ ok: false, op: o.op, error: 'bad' })}`;
  });
  await page.addInitScript(({ key, paged }) => {
    const listeners = [];
    const tell = () => setTimeout(() => listeners.forEach(fn => fn({ data: `pfiles:state:${JSON.stringify({ v: 2, write: true, del: true, mv: true, rmdir: true, ...(paged ? { page: true } : {}), can: true, all: true, key })}` })), 0);
    window.KPTUAppShell = {
      postMessage(m) {
        if (m === 'pfiles:hello') tell();
        if (/^pfiles:op:/.test(m)) window.__pfilesWrite(String(m)).then(reply => listeners.forEach(fn => fn({ data: reply })));
      },
      addEventListener(type, fn) { if (type === 'message') listeners.push(fn); },
    };
  }, { key: KEY, paged });
  await page.route('**/__phone/**', r => {
    const u = new URL(r.request().url());
    if (!u.pathname.endsWith('/files/list')) return r.fulfill({ status: 404, json: { error: 'not_found' } });
    st.reads.push(u.search);
    const dir = u.searchParams.get('dir') || '';
    if (!(dir in st.fs)) return r.fulfill({ status: 404, json: { error: 'not_found' } });
    const all = st.fs[dir];
    if (!paged) {
      if ([...u.searchParams.keys()].some(k => k !== 'dir')) return r.fulfill({ status: 400, json: { error: 'bad_request' } });
      return r.fulfill({ json: { dir, items: all.slice(0, 3000), more: all.length > 3000 } });
    }
    const off = Number(u.searchParams.get('offset') || 0), lim = Number(u.searchParams.get('limit') || 3000), end = Math.min(all.length, off + lim);
    const folders = all.filter(x => x.d).length;
    return r.fulfill({ json: { dir, items: all.slice(off, end), more: end < all.length, next: end < all.length ? end : null, total: all.length, folders, files: all.length - folders, images: all.length - folders } });
  });
  return st;
}
// 카메라 폴더 사진 칩([사진 n]) 글자가 바뀐 적이 있는지 화면 안에서 적는다(처음 그린 뒤 다른 숫자로 바뀌면 깜박임).
const watchChips = page => page.evaluate(() => {
  window.__chipTexts = [];
  const note = () => document.querySelectorAll('#filesRoot [data-fx-photos="ph:DCIM/Camera"]').forEach(b => { const t = b.textContent.trim(); if (!window.__chipTexts.includes(t)) window.__chipTexts.push(t); });
  new MutationObserver(note).observe(document.getElementById('filesRoot'), { subtree: true, childList: true, characterData: true });
});

for (const [label, vp] of [['폰 412', { width: 412, height: 915 }], ['폴드 880', { width: 880, height: 1000 }]]) {
  test.describe(`${label} · 0.5.34 앱(쪽 나눔)`, () => {
    test.use({ viewport: vp, userAgent: UA('0.5.34'), hasTouch: true, isMobile: true });

    test('카메라 14410장: 머리 숫자는 처음부터 14410 · 처음 쪽만 · 굴리면 이어 받아 끝까지 14410', async ({ page }) => {
      test.setTimeout(300000);
      const { errors } = await start(page, vp.width);
      const st = await phoneApp(page);
      await installViewPrefsServer(page);
      await page.reload();
      await openFiles(page, vp.width);
      await watchChips(page);
      if (vp.width < 600) {
        await tree(page).locator('[data-fx-tog="ph:DCIM"]').click();
        await phoneFolder(page, 'ph', 'DCIM/Camera');
      } else {
        await tree(page).getByRole('button', { name: 'DCIM 펼치기' }).click();
        await treeGo(page, 'ph', 'DCIM/Camera');
      }
      const chip = root(page).locator('[data-fx-list] [data-fx-photos="ph:DCIM/Camera"]');
      await expect(chip).toHaveText(/사진 14410/);
      // 처음 쪽만 받았다(1000줄) · 머리 줄은 전체 개수.
      const cameraReads = () => st.reads.filter(s => s.includes('Camera'));
      expect(cameraReads()[0]).toContain('offset=0&limit=1000');
      if (vp.width < 600) await expect(root(page).locator('[data-fx-focus="ph:DCIM/Camera"]')).toContainText('14,410');
      const more = root(page).locator('[data-fx-list] [data-fx-pmore="ph:DCIM/Camera"]');
      // [사진 n]을 접어 둔 동안에는 보일 줄이 없으므로 다음 쪽을 받지 않는다.
      await page.waitForTimeout(800);
      await expect(more).toHaveCount(0);
      expect(cameraReads().every(s => s.includes('offset=0&'))).toBe(true);
      await chip.click();
      const tiles = root(page).locator('[data-fx-list] [data-fx-row^="ph:DCIM/Camera/"]');
      await expect(tiles.first()).toBeVisible();
      await expect(more).toHaveCount(1);
      expect(await tiles.count()).toBeLessThan(14410);
      // 아래로 굴려 'n개 더 보기' 줄에 닿을 때마다 다음 쪽 — 끝까지.
      // 다음 쪽을 받아 다시 그린 뒤(칸 수가 늘어난 뒤)에 다시 굴린다 — 그리기 전에 굴리면 새 줄이 아래로 밀려나 닿지 않는다(사람도 다시 굴린다).
      for (let i = 0; i < 20 && await more.count(); i++) {
        const before = await tiles.count();
        // 'n개 더 보기' 줄은 목록 맨 끝이므로 끝까지 굴린다(화면 스크롤과 그 줄을 품은 스크롤 칸 모두).
        await page.evaluate(() => {
          const b = document.querySelector('#filesRoot [data-fx-list] [data-fx-pmore="ph:DCIM/Camera"]');
          for (let e = b?.parentElement; e; e = e.parentElement) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight;
          window.scrollTo(0, document.scrollingElement.scrollHeight);
        });
        await expect.poll(async () => (await tiles.count()) > before || !(await more.count()), { timeout: 20000, message: JSON.stringify({ i, before, reads: cameraReads() }) }).toBe(true);
      }
      await expect(more).toHaveCount(0, { timeout: 30000 });
      await expect(tiles).toHaveCount(14410);
      const offs = cameraReads().map(s => Number(new URLSearchParams(s).get('offset')));
      expect(new Set(offs).size).toBe(offs.length);
      expect(Math.max(...offs)).toBeGreaterThanOrEqual(13000);
      expect(offs.slice(0, 3)).toEqual([0, 1000, 4000]);
      // 숫자는 한 번도 바뀌지 않았다(3000 → 14410 같은 깜박임 없음).
      const texts = await page.evaluate(() => window.__chipTexts);
      expect(texts.every(t => /사진 14410/.test(t)), JSON.stringify(texts)).toBe(true);
      expect(errors).toEqual([]);
    });
  });
}

test.describe('폰 412 · 0.5.34 앱 폴더째 삭제', () => {
  test.use({ viewport: { width: 412, height: 915 }, userAgent: UA('0.5.34'), hasTouch: true, isMobile: true });

  test('3500장 폴더 [휴지통]: 처음 쪽만 보였어도 안 파일 3500개 모두 휴지통 + 폴더 삭제', async ({ page }) => {
    test.setTimeout(180000);
    const { errors } = await start(page, 412);
    const st = await phoneApp(page, { n: 3500 });
    await installViewPrefsServer(page);
    await page.reload();
    await openFiles(page, 412);
    await tree(page).locator('[data-fx-tog="ph:DCIM"]').click();
    await tree(page).locator('[data-fx-tog="ph:DCIM/Camera"]').click();
    await expect(tree(page).locator('[data-fx-photos="ph:DCIM/Camera"]')).toHaveText(/사진 3500/);
    await tree(page).locator('[data-fx-fold="ph:DCIM/Camera"] [data-fx-tmenu]').first().click();
    await page.locator('#rowMenu').getByRole('button', { name: '삭제', exact: true }).click();
    const ask = page.locator('.kptu-ask');
    await expect(ask).toContainText('안 파일 3500개');
    await ask.getByRole('button', { name: '삭제' }).click();
    await expect(page.locator('#kptuNotice')).toContainText('폴더 삭제', { timeout: 60000 });
    const trashed = st.ops.filter(o => o.includes('"op":"trash"')).flatMap(o => JSON.parse(o.slice(10)).paths);
    expect(trashed).toHaveLength(3500);
    expect(new Set(trashed).size).toBe(3500);
    expect(trashed).toContain('DCIM/Camera/가짜_03499.jpg');
    expect(st.ops.filter(o => o.includes('"op":"rmdir"'))).toEqual(['pfiles:op:{"op":"rmdir","paths":["DCIM/Camera"],"confirm":true}']);
    expect(errors).toEqual([]);
  });
});

test.describe('폰 412 · 옛 앱(쪽 나눔 없음)', () => {
  test.use({ viewport: { width: 412, height: 915 }, userAgent: UA('0.5.33'), hasTouch: true, isMobile: true });

  test("앞 3000줄만 받으면 '사진 3000+' · 새 앱이 있으면 '앱을 새로 받으면 모두 보여요' 한 줄 · offset을 보내지 않음", async ({ page }) => {
    test.setTimeout(120000);
    const { errors } = await start(page, 412);
    const st = await phoneApp(page, { paged: false });
    await page.route('**/app/phone-app.json*', r => r.fulfill({ json: { version: '0.5.34', url: APK('0.5.34') } }));
    await installViewPrefsServer(page);
    await page.reload();
    await openFiles(page, 412);
    await tree(page).locator('[data-fx-tog="ph:DCIM"]').click();
    await tree(page).locator('[data-fx-tog="ph:DCIM/Camera"]').click();
    await expect(tree(page).locator('[data-fx-photos="ph:DCIM/Camera"]')).toHaveText(/사진 3000\+/);
    await expect(tree(page).getByText('앱을 새로 받으면 모두 보여요')).toBeVisible();
    await expect(tree(page).locator('[data-fx-pmore]')).toHaveCount(0);
    expect(st.reads.every(s => !/offset|limit/.test(s))).toBe(true);
    expect(errors).toEqual([]);
  });
});

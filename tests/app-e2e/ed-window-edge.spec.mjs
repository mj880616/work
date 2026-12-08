import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {openKindMenu, basketKindButton} from './helpers/basket-kind.mjs';
import {openWriteFromEntry} from './helpers/write-opener.mjs';
import {edWin} from './helpers/note-editor.mjs';
// EW-창가장자리(V90-EW1, 2026-12-08 사용자: "PC에서 노트 큰 쓰기 창을 열면 창 왼쪽·오른쪽 끝 바깥에 뒤 화면 테두리 선이 가늘게 삐져나와 보임").
// 원인: 창 좌우를 CSS px 정수로 반올림(Math.round)했는데 뒤 본문 칸은 소수점 자리(예: 209.67 → 1408.33)라, 125%·150%·175% 같은 분수 배율에서
// 창 가장자리와 뒤 카드·줄 테두리가 서로 다른 장치 픽셀에 그려져 한 줄이 비쳤다.
// 지킴: 큰 창(ed-window 하나가 노트·업데이트·보고·조직 기록 창을 모두 그린다)을 연 동안
//  ① 창 사각형이 본문 칸(머리줄) 사각형을 덮는다(바깥으로만 올림),
//  ② 창 좌우 끝 바깥 1~3px(창 둘레 덮개 안)을 누르면 뒤 화면 요소가 아니라 창이 받는다(elementFromPoint),
//  ③ 실제 그린 화면에서 창 좌우 끝 바깥 장치 픽셀 줄이 화면 바탕색 그대로다(스크린샷 픽셀),
//  ④ 창 크기를 바꾸거나(window resize) 왼쪽 메뉴를 접은 채 열어도 같다.
// 서버는 흉내 낸 것이고 노트 이름·글은 모두 가짜다. 폭 884는 폴드 펼침, 나머지는 PC.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const at = '2026-10-03T01:00:00Z';
const notes = Array.from({length: 14}, (_, i) => ({id: 'n' + i, workspace_id: 'w', kind: 'note', title: '예시 노트 ' + i, raw_text: '예시 본문 ' + i, occurred_at: at, created_at: at, updated_at: at, archived_at: null, ai_export_allowed: true, attachments: [], metadata: {}, doc: null}));

async function openNoteList(page) {
  await openHome(page, {features: []});
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const q = new URL(r.request().url()).searchParams;
    if (r.request().method() === 'GET') {
      if (q.get('metadata')) return r.fulfill({json: []});
      return r.fulfill({json: notes.filter(x => !q.get('kind') || 'eq.' + x.kind === q.get('kind')).slice(Number(q.get('offset') || 0))});
    }
    return r.fulfill({json: []});
  });
  await page.route(SB + '/rest/v1/app_record_links?**', r => new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback());
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await openKindMenu(page, 'note');
  await basketKindButton(page, 'note').click();
  await expect(page.locator('[data-note-row="n0"]')).toBeVisible();
}
async function openNewNote(page) {
  await page.locator('[data-note-list] [data-quick-big]').click();
  await expect(edWin(page)).toBeVisible();
  await expect(edWin(page)).toHaveAttribute('data-ed-nav', 'side');
  await expect(edWin(page).locator('.ed-window-body .ProseMirror')).toBeVisible();
}
// 화면에 그린 그대로의 장치 픽셀을 읽는다(스크린샷 → 빈 쪽의 canvas). 이미지 도구를 따로 깔지 않는다.
async function pixelsOf(page, clip) {
  const png = (await page.screenshot({clip})).toString('base64');
  const other = await page.context().newPage();
  try {
    return await other.evaluate(async b64 => {
      const bmp = await createImageBitmap(await (await fetch('data:image/png;base64,' + b64)).blob());
      const canvas = new OffscreenCanvas(bmp.width, bmp.height), ctx = canvas.getContext('2d');
      ctx.drawImage(bmp, 0, 0);
      return {width: bmp.width, height: bmp.height, data: Array.from(ctx.getImageData(0, 0, bmp.width, bmp.height).data)};
    }, png);
  } finally { await other.close(); }
}
// 창 사각형·본문 칸(머리줄) 사각형, 창 좌우 끝 바깥 1~3px을 누르면 받는 요소.
const frame = page => page.evaluate(() => {
  const w = document.querySelector('#edWindow'), line = document.querySelector('#appView>.app-topline');
  const R = w.getBoundingClientRect(), C = line.getBoundingClientRect(), dpr = window.devicePixelRatio;
  const desc = e => e ? e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + [...e.classList].slice(0, 3).join('.') : 'none';
  const stray = [];
  for (let y = Math.ceil(R.top) + 16; y < R.bottom - 16; y += 24) {
    for (const x of [R.left - 0.5, R.left - 1.5, R.left - 2.5, R.right + 0.5, R.right + 1.5, R.right + 2.5]) {
      if (x < 0 || x >= document.documentElement.clientWidth) continue; // 화면 밖(창이 화면 끝까지 쓰는 모양)은 뒤 화면이 없다
      const e = document.elementFromPoint(x, y);
      if (!e || !(e === w || w.contains(e))) stray.push(`x${x.toFixed(2)} y${y} ${desc(e)}`);
    }
  }
  return {dpr, win: {left: R.left, right: R.right, top: R.top, bottom: R.bottom}, col: {left: C.left, right: C.right}, width: document.documentElement.clientWidth, stray: [...new Set(stray)], bg: getComputedStyle(document.body).backgroundColor};
});
// 창 좌우 끝 바깥 장치 픽셀 4줄(왼쪽 바깥 4줄, 오른쪽 바깥 4줄)의 높이 전체가 화면 바탕색인지.
async function ringIsBackground(page, f) {
  if (f.win.left < 4 || f.width - f.win.right < 4) return []; // 창이 화면 끝까지 쓰는 모양(메뉴 접힘·폰)은 바깥 줄이 없다
  const dpr = f.dpr, top = Math.ceil(f.win.top + 16), height = Math.floor(f.win.bottom - 16) - top;
  const L = Math.round(f.win.left * dpr), Rr = Math.round(f.win.right * dpr);
  const parse = s => s.match(/\d+/g).slice(0, 3).map(Number), bg = parse(f.bg), bad = [];
  for (const [name, startX] of [['왼쪽', L - 4], ['오른쪽', Rr]]) {
    // clip은 CSS px 단위라 장치 픽셀 4줄을 담는 넓이로 잡고, 4줄만 골라 읽는다.
    const clip = {x: startX / dpr - 1, y: top, width: 4 / dpr + 2, height};
    const shot = await pixelsOf(page, clip);
    const first = Math.round((startX / dpr - clip.x) * dpr);
    for (let k = 0; k < 4; k++) {
      let n = 0, sample = null;
      for (let y = 0; y < shot.height; y++) {
        const i = (y * shot.width + first + k) * 4, c = [shot.data[i], shot.data[i + 1], shot.data[i + 2]];
        if (Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) > 3) { n++; sample ||= c.join(','); }
      }
      if (n) bad.push(`${name} 바깥 ${k + 1}번째 줄 ${n}칸 다름(예 ${sample}, 바탕 ${bg.join(',')})`);
    }
  }
  return bad;
}
async function expectClean(page, label) {
  const f = await frame(page);
  // ① 창이 본문 칸을 덮는다(바깥으로만 올림 — 아래 한 장치 픽셀 이내).
  const slack = 1 / f.dpr + 0.02;
  expect(f.win.left, `${label} 창 왼쪽이 본문 칸 왼쪽(${f.col.left})보다 안쪽`).toBeLessThanOrEqual(f.col.left + 0.001);
  expect(f.win.right, `${label} 창 오른쪽이 본문 칸 오른쪽(${f.col.right})보다 안쪽`).toBeGreaterThanOrEqual(f.col.right - 0.001);
  expect(f.col.left - f.win.left, `${label} 창 왼쪽이 본문 칸에서 너무 바깥`).toBeLessThanOrEqual(slack);
  expect(f.win.right - f.col.right, `${label} 창 오른쪽이 본문 칸에서 너무 바깥`).toBeLessThanOrEqual(slack);
  // ② 창 좌우 끝 바깥 1~3px은 뒤 화면 요소가 아니라 창이 받는다.
  expect(f.stray, `${label} 창 끝 바깥에서 뒤 화면 요소가 눌림`).toEqual([]);
  // ③ 실제 그린 화면의 창 끝 바깥 줄이 바탕색.
  expect(await ringIsBackground(page, f), `${label} 창 끝 바깥에 뒤 화면 선이 비침`).toEqual([]);
  return f;
}

const WIDTHS = [884, 1280, 1366, 1440, 1600, 1920], SCALES = [1, 1.25, 1.5, 1.75];
for (const dsf of SCALES) {
  test.describe(`화면 배율 ${dsf}`, () => {
    test.use({deviceScaleFactor: dsf});
    for (const width of WIDTHS) {
      test(`새 노트 큰 창: 목록이 찬 화면에서 창 좌우 끝 바깥에 뒤 화면이 안 비침 ${width}`, async ({page}) => {
        const errors = [];
        page.on('pageerror', e => errors.push(e.message));
        await page.setViewportSize({width, height: 900});
        await openNoteList(page);
        await openNewNote(page);
        await expectClean(page, `${width}@${dsf}`);
        // ④-a 창을 연 채 창 크기를 바꾼다(PC 폭 안에서).
        const narrower = width > 1000 ? width - 90 : width - 40;
        await page.setViewportSize({width: narrower, height: 860});
        await expect.poll(async () => (await frame(page)).width).toBe(narrower);
        await expect.poll(async () => { const f = await frame(page); return f.col.left - f.win.left >= -0.001 && f.win.right - f.col.right >= -0.001; }).toBe(true);
        await expectClean(page, `${narrower}@${dsf} 크기 바꾼 뒤`);
        expect(errors).toEqual([]);
      });
    }
  });
}

// ④-b 왼쪽 메뉴를 접은 채 열어도 창 뒤로 뒤 화면이 비치지 않는다(창이 화면 끝까지 쓰거나, 쓰더라도 본문 칸을 덮는다).
for (const dsf of [1, 1.25, 1.5]) {
  test.describe(`메뉴 접음 배율 ${dsf}`, () => {
    test.use({deviceScaleFactor: dsf});
    test(`왼쪽 메뉴를 접고 연 새 노트 큰 창 1440@${dsf}`, async ({page}) => {
      await page.setViewportSize({width: 1440, height: 900});
      await openNoteList(page);
      await page.locator('#appView > .app-topline .topline-nav-toggle').click();
      await expect(page.locator('#appView')).toHaveClass(/nav-collapsed/);
      await page.locator('[data-note-list] [data-quick-big]').click();
      await expect(edWin(page)).toBeVisible();
      await expect(edWin(page).locator('.ed-window-body .ProseMirror')).toBeVisible();
      const f = await frame(page);
      expect(f.win.left).toBeLessThanOrEqual(f.col.left + 0.001);
      expect(f.win.right).toBeGreaterThanOrEqual(f.col.right - 0.001);
      expect(f.stray).toEqual([]);
      expect(await ringIsBackground(page, f)).toEqual([]);
    });
  });
}

// ⑤ 같은 큰 창 부품을 쓰는 다른 창(업데이트 창 — 사업 보고·조직 기록 창도 같은 ed-window.js)도 같은 틀.
for (const [width, dsf] of [[1440, 1.25], [1366, 1.25], [1600, 1.5]]) {
  test.describe(`업데이트 창 배율 ${dsf}`, () => {
    test.use({deviceScaleFactor: dsf});
    test(`업데이트 큰 창도 창 끝 바깥에 뒤 화면이 안 비침 ${width}@${dsf}`, async ({page}) => {
      await page.setViewportSize({width, height: 900});
      await openHome(page, {features: []});
      await openWriteFromEntry(page, width);
      await expect(edWin(page)).toHaveAttribute('data-ed-nav', 'side');
      await expectClean(page, `업데이트 ${width}@${dsf}`);
    });
  });
}

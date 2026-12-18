import { test, expect } from '@playwright/test';
import { boardFixture, nbBox, nbCenter } from './helpers/note-board-fixture.mjs';
import { chooseBasketKind } from './helpers/basket-kind.mjs';

// S87-09 보드 노트·파일 카드 A안(사용자 결정 "A안", docs/design/approved/board-card-A.md) + 열기 규칙(사용자 요청:
// "보드에서 노트 한 번 선택하면 선택만 / 더블 클릭 또는 터치 하면 노트로 들어가는").
// - 카드 = 아이콘 + 제목 글자만(박스·테두리·그림자 없음). 고르면 점선 테두리 + 연한 남색 바탕.
// - 한 번 누름(마우스 클릭·손가락 한 번) = 고르기만. 더블클릭·빠른 두 번 터치(손가락을 뗀 시각 간격 450ms 안)·키보드 Enter = 열기. 느린 두 번째 터치는 열기가 아니다.
// - 끌기·크기·연결선은 그대로. 이름·글은 지어낸 것.
test.use({ hasTouch: true });
test.describe.configure({ timeout: 120000 });
const BID = 'bs87009';
const N = 10;
const detail = page => page.locator('[data-note-detail]');
const noteCard = page => page.locator('[data-nb-card="n1"]');
const fileCard = page => page.locator('[data-nb-card="f1"]');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
async function setup(page, width, { photo = false } = {}) {
  const fx = await boardFixture(page, width, { bid: BID, open: false, notes: [{ id: 'n2', title: '나 노트', boards: { [BID]: { x: 420, y: 640, r: 0, z: 1 } } }, { id: 'n3', title: '다 노트', boards: { [BID]: { x: 420, y: 780, r: 0, z: 3 } } }] });
  fx.rows.push({ ...fx.rows[0], id: 'f1', title: '교섭 자료.pdf', raw_text: '', attachments: [{ drive_file_id: 'df1', file_name: '교섭 자료.pdf', mime_type: 'application/pdf', size_bytes: 2048 }], metadata: { boards: { [BID]: { x: 40, y: 760, r: 0, z: 2 } } } });
  if (photo) {
    fx.rows.push({ ...fx.rows[0], id: 'p1', title: '현장 사진', raw_text: '', attachments: [{ drive_file_id: 'dp1', file_name: 'p.png', mime_type: 'image/png', size_bytes: 68 }], metadata: { boards: { [BID]: { x: 250, y: 760, r: 0, z: 4 } } } });
    await page.route(u => u.pathname === '/functions/v1/basket-files', r => r.request().method() === 'OPTIONS' ? r.fulfill({ status: 204, body: '' }) : r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
  }
  await page.context().route('https://drive.google.com/**', r => r.fulfill({ status: 200, contentType: 'text/html', body: '<p>drive</p>' }));
  await openBoard(page, photo ? 5 : 4);
  return fx;
}
async function openBoard(page, count = 4) {
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await page.locator('[data-read-bar-item="board"]:visible').click();
  await expect(page.locator('[data-note-board] [data-nb-card]')).toHaveCount(count);
  const fit = page.locator('[data-nb-fit]'); // 폰 좁은 화면에서도 카드 셋이 모두 보이게
  if (await fit.isVisible()) await fit.click();
}
// 실제 터치(CDP)의 손가락 시각(main 시험 깨짐 #4296·#4453, 같은 시험 두 번째 흔들림의 원인):
// 앱은 두 번 터치 간격을 click의 event.timeStamp로 잰다. 실제 폰에서 이 값은 손가락을 뗀 시각(입력 시각)이다.
// 그런데 시험의 가짜 시계(openHome의 page.clock.setFixedTime)는 Event.prototype.timeStamp를 '처음 읽은 순간의 가짜 performance.now()'로 바꾼다.
// 그래서 시험에서는 간격 = 앱 click 처리기가 돈 시각의 차이가 되어, 첫 터치의 고르기 다시 그리기·CI 부하만큼 부풀어 350ms 두 번 터치가 450ms를 넘었다.
// (CDP 명령에 준 timestamp도 이 가짜 값에 가려 쓰이지 않았다.) 고침: 가짜 시계가 붙기 전에 진짜 timeStamp 읽기를 챙겨 두었다가 화면을 연 뒤 되돌리고,
// 터치마다 손가락 시각(timestamp)을 직접 준다 — 실제 폰처럼 간격이 화면 바쁨과 무관하게 정확히 gap이 된다. 앱 코드는 바꾸지 않는다.
async function keepRealEventTime(page) {
  await page.addInitScript(() => { Object.defineProperty(window, '__realEventTimeStamp', { value: Object.getOwnPropertyDescriptor(Event.prototype, 'timeStamp') }); });
}
async function useRealEventTime(page) {
  const native = await page.evaluate(() => { const d = window.__realEventTimeStamp; Object.defineProperty(Event.prototype, 'timeStamp', d); return String(d?.get).includes('[native code]'); });
  expect(native).toBe(true); // 가짜 시계보다 먼저 챙겼는지(챙긴 것이 진짜 읽기인지) 확인
}
const touch = (cdp, type, p, at) => cdp.send('Input.dispatchTouchEvent', { type, timestamp: at, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y, id: 0 }] });
// 한 번 터치 = touchStart + touchEnd(손가락 30ms 닿음). at = 손가락이 닿은 시각(초, 기본 지금).
async function tap(cdp, p, at = Date.now() / 1000) { await touch(cdp, 'touchStart', p, at); await touch(cdp, 'touchEnd', p, at + 0.03); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
// 손가락 간격 gap(ms)의 두 번 터치: 두 번째 터치의 손가락 시각 = 첫 터치 + gap(앱이 재는 간격이 정확히 gap). 실제 시간도 gap만큼 쉰 뒤 보낸다.
async function tapTwice(cdp, p, gap) {
  const t0 = Date.now() / 1000;
  await tap(cdp, p, t0);
  await sleep(Math.max(0, t0 * 1000 + gap - Date.now()));
  await tap(cdp, p, t0 + gap / 1000);
}

test('모양: 노트·파일 카드는 상자·테두리·그림자 없이 아이콘 18px + 제목 14px, 고르면 점선 + 연한 바탕, 폭 약 210 (1280)', async ({ page }) => {
  const { errors } = await setup(page, 1280);
  for (const c of [noteCard(page), fileCard(page)]) {
    const st = await c.evaluate(el => { const s = getComputedStyle(el), t = getComputedStyle(el.querySelector('.nb-title, .nb-file-name')), i = el.querySelector('.nb-ic').getBoundingClientRect(); return { bg: s.backgroundColor, bw: s.borderTopColor, shadow: s.boxShadow, fs: t.fontSize, icon: Math.round(i.width), w: Math.round(el.getBoundingClientRect().width) }; });
    expect(st.bg).toBe('rgba(0, 0, 0, 0)'); expect(st.bw).toBe('rgba(0, 0, 0, 0)'); expect(st.shadow).toBe('none');
    expect(st.fs).toBe('14px'); expect(st.icon).toBe(18);
  }
  expect(Math.round((await nbBox(noteCard(page))).width)).toBe(210);
  await noteCard(page).click();
  await expect(noteCard(page)).toHaveClass(/nb-sel/);
  const sel = await noteCard(page).evaluate(el => { const s = getComputedStyle(el); return { style: s.borderTopStyle, w: s.borderTopWidth, bg: s.backgroundColor }; });
  expect(sel.style).toBe('dashed'); expect(parseFloat(sel.w)).toBeGreaterThanOrEqual(1); // 1.5px는 1배 화면에서 1px로 그려진다
  expect(sel.bg).not.toBe('rgba(0, 0, 0, 0)');
  await expect(fileCard(page).locator('.nb-file')).toHaveAttribute('data-kind', 'pdf');
  expect(errors).toEqual([]);
});

test('PC: 한 번 누름 = 고르기만(열리지 않음), 더블클릭 = 열기, 선택한 카드 Enter = 열기 — 노트·파일 각 10회 (1280)', async ({ page }) => {
  const { errors } = await setup(page, 1280);
  for (let i = 0; i < N; i++) { // ① 한 번 누름 = 선택만
    await noteCard(page).locator('.nb-open').click();
    await expect(noteCard(page)).toHaveClass(/nb-sel/);
    await expect(detail(page)).toBeHidden();
    await fileCard(page).locator('.nb-open').click();
    await expect(fileCard(page)).toHaveClass(/nb-sel/);
  }
  for (let i = 0; i < N; i++) { // ② 더블클릭 = 노트로 들어감
    await noteCard(page).locator('.nb-open').dblclick();
    await expect(detail(page)).toBeVisible();
    await expect(detail(page)).toContainText('가 노트');
    await openBoard(page);
  }
  for (let i = 0; i < N; i++) { // 파일 칸 더블클릭 = 보드 위에서 파일 열기(노트 화면으로 가지 않음)
    const popup = page.waitForEvent('popup');
    await fileCard(page).locator('.nb-open').dblclick();
    const p = await popup; expect(p.url()).toContain('df1'); await p.close();
    await expect(detail(page)).toBeHidden();
  }
  for (let i = 0; i < 3; i++) { // 키보드: 초점(=고르기) + Enter = 열기
    await noteCard(page).locator('.nb-open').focus();
    await expect(noteCard(page)).toHaveClass(/nb-sel/);
    await expect(detail(page)).toBeHidden();
    await page.keyboard.press('Enter');
    await expect(detail(page)).toBeVisible();
    await openBoard(page);
  }
  expect(errors).toEqual([]);
});

test('PC: 끌기·크기·연결선은 그대로 — 각 10회 (1280)', async ({ page }) => {
  const { errors, rows, linkRows } = await setup(page, 1280);
  const place = id => rows.find(r => r.id === id).metadata.boards[BID];
  const ids = ['n1', 'n2', 'f1', 'n3'], pairs = ids.flatMap(f => ids.filter(t => t !== f).map(t => [f, t])).slice(0, N); // 같은 두 카드 사이 선은 하나뿐이라 서로 다른 짝 10개
  for (let i = 0; i < N; i++) { // 연결선: 연결점에서 다른 카드로 끌기 → 선이 하나씩 늘어난다(열리지 않음)
    const from = page.locator(`[data-nb-card="${pairs[i][0]}"]`), to = page.locator(`[data-nb-card="${pairs[i][1]}"]`);
    await from.hover();
    const a = await nbCenter(from.locator('[data-nb-handle="top"]')), b = await nbCenter(to.locator('.nb-open'));
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(b.x, b.y, { steps: 8 }); await page.mouse.up();
    await expect.poll(() => linkRows.length).toBe(i + 1);
    await expect(detail(page)).toBeHidden();
  }
  for (let i = 0; i < N; i++) { // 끌기
    const before = place('n1').x, c = await nbCenter(noteCard(page).locator('.nb-open'));
    await page.mouse.move(c.x, c.y); await page.mouse.down(); await page.mouse.move(c.x + 24, c.y, { steps: 6 }); await page.mouse.up();
    await expect.poll(() => place('n1').x).toBeGreaterThan(before);
    await expect(detail(page)).toBeHidden();
  }
  for (let i = 0; i < N; i++) { // 크기: 고른 카드 오른쪽 아래 손잡이
    await noteCard(page).locator('.nb-open').click();
    const before = place('n1').w || 210, h = await nbCenter(noteCard(page).locator('[data-nb-resize="se"]'));
    await page.mouse.move(h.x, h.y); await page.mouse.down(); await page.mouse.move(h.x + 14, h.y + 4, { steps: 5 }); await page.mouse.up();
    await expect.poll(() => place('n1').w).toBeGreaterThan(before);
  }
  expect(errors).toEqual([]);
});

test.describe('폰 412 실제 터치(CDP)', () => {
  test.use({ viewport: { width: 412, height: 860 }, isMobile: true });
  test('한 번 터치 = 고르기만, 빠른 두 번 터치 = 열기, 느린 두 번째 터치 = 열기 아님 — 각 10회', async ({ page }) => {
    await keepRealEventTime(page);
    const { errors } = await setup(page, 412);
    await useRealEventTime(page);
    const cdp = await page.context().newCDPSession(page);
    // 카드가 다시 그려지는 순간에도 안 끊기게 화면 좌표를 한 번에 읽는다.
    const at = l => l.evaluate(el => { const b = el.querySelector('.nb-open').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    for (let i = 0; i < N; i++) { // ① 한 번 터치
      await tap(cdp, await at(noteCard(page)));
      await expect(noteCard(page)).toHaveClass(/nb-sel/);
      await expect(detail(page)).toBeHidden();
      await sleep(700); // 다음 반복의 첫 터치가 앞 터치와 두 번 터치로 붙지 않게(450ms 기준보다 충분히 길게)
    }
    for (let i = 0; i < N; i++) { // 느린 두 번째 터치(600ms 뒤)는 열기가 아니다
      await tapTwice(cdp, await at(noteCard(page)), 600);
      await expect(noteCard(page)).toHaveClass(/nb-sel/);
      await expect(detail(page)).toBeHidden();
      await sleep(700);
    }
    for (let i = 0; i < N; i++) { // ② 빠른 두 번 터치 = 노트로 들어감
      const p = await at(noteCard(page));
      await tapTwice(cdp, p, 90);
      await expect(detail(page)).toBeVisible();
      await expect(detail(page)).toContainText('가 노트');
      await openBoard(page);
    }
    for (let i = 0; i < N; i++) { // 파일 칸: 한 번 = 고르기, 빠른 두 번 = 열기
      const p = await at(fileCard(page)), popup = page.waitForEvent('popup', { timeout: 3000 }).catch(() => null);
      await tap(cdp, p);
      await expect(fileCard(page)).toHaveClass(/nb-sel/);
      await sleep(700);
      await tapTwice(cdp, p, 90);
      const pg = await popup; expect(pg?.url()).toContain('df1'); await pg.close();
      await expect(detail(page)).toBeHidden();
      await sleep(700);
    }
    expect(errors).toEqual([]);
  });
  test('손가락 간격 250·300·350ms 두 번 터치도 열린다 — 간격마다 10회', async ({ page }) => {
    await keepRealEventTime(page);
    const { errors } = await setup(page, 412);
    await useRealEventTime(page);
    const cdp = await page.context().newCDPSession(page);
    const at = l => l.evaluate(el => { const b = el.querySelector('.nb-open').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    for (const gap of [250, 300, 350]) {
      for (let i = 0; i < N; i++) {
        const p = await at(noteCard(page));
        await tapTwice(cdp, p, gap);
        await expect(detail(page)).toBeVisible();
        await expect(detail(page)).toContainText('가 노트');
        await openBoard(page);
        await sleep(700);
      }
    }
    expect(errors).toEqual([]);
  });

  test('사진 카드: 한 번 터치 = 고르기만, 빠른 두 번 터치 = 보드 위 크게 보기 (파일 카드와 같은 규칙) — 10회', async ({ page }) => {
    await keepRealEventTime(page);
    const { errors } = await setup(page, 412, { photo: true });
    await useRealEventTime(page);
    const cdp = await page.context().newCDPSession(page);
    const photoCard = page.locator('[data-nb-card="p1"]'), view = page.locator('[data-basket-photo-view]');
    const at = l => l.evaluate(el => { const b = el.querySelector('.nb-open').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
    for (let i = 0; i < N; i++) {
      const p = await at(photoCard);
      await tap(cdp, p);
      await expect(photoCard).toHaveClass(/nb-sel/);
      await expect(view).toBeHidden(); await expect(detail(page)).toBeHidden();
      await sleep(700);
      await tapTwice(cdp, p, 90);
      await expect(view).toBeVisible(); await expect(detail(page)).toBeHidden();
      await page.keyboard.press('Escape');
      await expect(view).toBeHidden();
      await sleep(700);
    }
    expect(errors).toEqual([]);
  });

  test('카드를 고르면 막대에 색·테두리·모양 단추가 없고 굵게·글자 크기·수정·삭제는 있다 (노트·파일·사진)', async ({ page }) => {
    const { errors } = await setup(page, 412, { photo: true });
    for (const id of ['n1', 'f1', 'p1']) {
      await page.locator(`[data-nb-card="${id}"] .nb-open`).click();
      const bar = page.locator('[data-nb-bar]');
      await expect(bar).toBeVisible();
      for (const k of ['tone', 'stroke', 'shape']) await expect(bar.locator(`[data-nb-bar-open="${k}"]`)).toBeHidden();
      await expect(bar.locator('[data-nb-bar-del]')).toBeVisible();
      if (id === 'n1') { await expect(bar.locator('[data-nb-bar-open="ink"]')).toBeVisible(); await expect(bar.locator('[data-nb-font="1"]')).toBeVisible(); }
    }
    expect(errors).toEqual([]);
  });
});

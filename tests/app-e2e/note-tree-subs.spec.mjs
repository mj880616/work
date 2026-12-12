// NTR1 노트 나무(요청 #3984, docs/design/note-tree-records.md 1단계): 노트 목록·PC 옆 나무에서 하위 노트가 있는 노트는 ▸(그 자리에서 펼침·접힘),
// 노트를 다른 노트 줄 가운데에 끌어 놓으면 그 노트 안으로(parent_note_id), 하위 노트를 폴더에 놓으면 밖으로. 세 단계를 넘거나 자기 아래로는 놓을 표시가 없다.
// 가짜 서버는 운영 길목(private.app_note_parent_guard)처럼 순환·세 단계를 거절한다. 합성 노트·가짜 이름만. 폰 412·폴드 884·PC 1280.
import {test, expect} from '@playwright/test';
import {openHome} from './helpers/home-entry.mjs';
import {chooseBasketKind} from './helpers/basket-kind.mjs';
import {touchDrag} from './helpers/touch-drag.mjs';

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const F = 'c4000000-0000-4000-8000-0000000000f1';
const P = 'c4000000-0000-4000-8000-000000000001', C = 'c4000000-0000-4000-8000-000000000002', G = 'c4000000-0000-4000-8000-000000000003';
const D = 'c4000000-0000-4000-8000-000000000004', E = 'c4000000-0000-4000-8000-000000000005';
const row = (id, title, updated_at, {parent = null, folder = true} = {}) => ({id, workspace_id: 'w', kind: 'note', title, raw_text: `${title} 본문`, occurred_at: updated_at, created_at: updated_at, updated_at,
  archived_at: null, ai_export_allowed: true, attachments: [], metadata: folder ? {folder_id: F, folder: '가상 폴더'} : {}, parent_note_id: parent, deleted_at: null});

async function fixture(page, width, {grand = false} = {}) {
  await page.setViewportSize({width, height: 900});
  const errors = [], patches = [];
  page.on('pageerror', e => errors.push(e.message));
  await openHome(page);
  const rows = [row(P, '상위 시험 노트', '2026-10-16T01:00:00Z'), row(C, '하위 시험 노트', '2026-10-15T01:00:00Z', {parent: P}),
    row(D, '옮길 시험 노트', '2026-10-14T01:00:00Z'), row(E, '밖 시험 노트', '2026-10-13T01:00:00Z', {folder: false})];
  if (grand) rows.push(row(G, '셋째 시험 노트', '2026-10-12T01:00:00Z', {parent: C}));
  const byId = id => rows.find(n => n.id === id);
  const level = id => { let n = 0; for (let cur = byId(id); cur && n < 20; cur = byId(cur.parent_note_id)) n++; return n; };
  const height = id => 1 + Math.max(0, ...rows.filter(n => n.parent_note_id === id).map(n => height(n.id)));
  let clock = 0;
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_notes', async r => {
    const req = r.request(), q = new URL(req.url()).searchParams;
    const pick = x => (!q.get('kind') || 'eq.' + x.kind === q.get('kind')) && (!q.get('id') || 'eq.' + x.id === q.get('id')) && (!q.get('updated_at') || 'eq.' + x.updated_at === q.get('updated_at'));
    if (req.method() === 'GET') return r.fulfill({json: rows.filter(pick).map(x => structuredClone(x))});
    if (req.method() === 'PATCH') {
      const body = req.postDataJSON(), hit = rows.filter(pick);
      if (Object.hasOwn(body, 'parent_note_id')) {
        patches.push({id: q.get('id')?.slice(3), parent: body.parent_note_id, folder: body.metadata?.folder_id ?? null});
        const to = body.parent_note_id;
        for (const x of hit) { // 서버 길목 흉내: 순환·세 단계
          for (let cur = to; cur; cur = byId(cur)?.parent_note_id) if (cur === x.id) return r.fulfill({status: 400, json: {code: '23514', message: 'NOTE_PARENT_CYCLE: a note cannot sit under its own sub-note'}});
          if (to && level(to) + height(x.id) > 3) return r.fulfill({status: 400, json: {code: '23514', message: 'NOTE_PARENT_DEPTH: sub-notes go 3 levels deep at most'}});
        }
      }
      hit.forEach(x => Object.assign(x, structuredClone(body), {updated_at: `2026-10-20T0${++clock}:00:00Z`}));
      return r.fulfill({json: hit.map(x => structuredClone(x))});
    }
    return r.fulfill({status: 500, json: {}});
  });
  await page.route(u => u.origin === SB && u.pathname === '/rest/v1/app_note_folders', r => r.request().method() === 'GET'
    ? r.fulfill({json: [{id: F, workspace_id: 'w', parent_id: null, name: '가상 폴더', sort_order: 1024, created_at: '2026-10-01T00:00:00Z'}]}) : r.fulfill({status: 500, json: {}}));
  await page.route(SB + '/rest/v1/app_record_links?**', r => (new URL(r.request().url()).searchParams.has('note_id') ? r.fulfill({json: []}) : r.fallback()));
  await page.evaluate(() => window.KPTURouter.go('basket'));
  await chooseBasketKind(page, 'note');
  await expect(page.locator('[data-nx-count]')).toHaveText(`노트 · ${rows.length}`);
  return {rows, patches, errors};
}
const rowsBox = page => page.locator('[data-note-rows]');
const tree = page => page.locator('[data-nx-tree]');
const noteIn = (box, id) => box.locator(`[data-nx-note="${id}"]`);
const tog = (box, id) => noteIn(box, id).locator('[data-nx-sub-tog]');
// 줄 가운데(세로)·제목 위로 끌기(마우스). 가운데 ½ = 그 노트 안으로.
async function mouseDrag(page, from, to, {dy = 0} = {}) {
  await from.scrollIntoViewIfNeeded();
  const a = await from.boundingBox();
  await page.mouse.move(a.x + 60, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + 70, a.y + a.height / 2 + 6, {steps: 3});
  const b = await to.boundingBox();
  await page.mouse.move(b.x + 80, b.y + b.height / 2 + dy, {steps: 10});
  return async () => { await page.mouse.up(); };
}

test.describe('NTR1 노트 나무 — PC 1280', () => {
  test('오른쪽 목록·왼쪽 나무: 하위 노트가 있는 노트만 ▸, 누르면 그 자리에서 펼침·접힘(줄 이름은 노트 열기)', async ({page}) => {
    const f = await fixture(page, 1280);
    await tree(page).locator(`[data-nx-folder="${F}"] .ft-main`).click();
    const pane = rowsBox(page);
    await expect(noteIn(pane, P)).toBeVisible();
    await expect(noteIn(pane, C)).toHaveCount(0); // 하위 노트는 접혀 있다
    await expect(tog(pane, P)).toHaveAttribute('aria-expanded', 'false');
    await expect(tog(pane, D)).toHaveCount(0); // 하위가 없는 노트는 빈 자리만
    await expect(noteIn(pane, D).locator('.nx-sub-tog.ft-tog-none')).toHaveCount(1);
    // 줄 제목 시작이 서로 맞는다(꺾쇠 자리 미리 잡음)
    const xP = (await noteIn(pane, P).locator('.basket-title-text').boundingBox()).x, xD = (await noteIn(pane, D).locator('.basket-title-text').boundingBox()).x;
    expect(Math.abs(xP - xD)).toBeLessThan(1.5);
    await tog(pane, P).click();
    await expect(tog(pane, P)).toHaveAttribute('aria-expanded', 'true');
    await expect(noteIn(pane, C)).toBeVisible();
    const order = await pane.locator('[data-nx-note]').evaluateAll(els => els.map(el => el.dataset.nxNote));
    expect(order.indexOf(C)).toBe(order.indexOf(P) + 1);
    const xC = (await noteIn(pane, C).locator('.basket-title-text').boundingBox()).x;
    expect(xC).toBeGreaterThan(xP + 8); // 한 칸 들여
    await expect(page.locator('[data-note-detail]')).toBeHidden(); // 꺾쇠는 노트를 열지 않는다
    await tog(pane, P).click();
    await expect(noteIn(pane, C)).toHaveCount(0);
    // 왼쪽 나무: 폴더를 펼치면 노트 줄에도 ▸, 누르면 그 자리에서 펼침
    const left = tree(page);
    if (!(await noteIn(left, P).count())) await left.locator(`[data-nx-tog="${F}"]`).click();
    await expect(tog(left, P)).toBeVisible();
    await tog(left, P).click();
    await expect(noteIn(left, C)).toBeVisible();
    // 줄 이름 누르기 = 노트 열기
    await noteIn(left, C).locator('[data-note-row]').click();
    await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toContainText('하위 시험 노트 본문');
    expect(f.errors).toEqual([]);
  });

  test('노트를 다른 노트 줄 가운데에 놓으면 그 노트 안으로 — 서버에 상위·폴더를 보내고, [되돌리기]로 제자리', async ({page}) => {
    const f = await fixture(page, 1280);
    await tree(page).locator(`[data-nx-folder="${F}"] .ft-main`).click();
    const pane = rowsBox(page);
    const drop = await mouseDrag(page, noteIn(pane, D).locator('[data-note-row]'), noteIn(pane, P));
    await expect(noteIn(pane, P)).toHaveClass(/nx-drop/); // 가운데 = 안으로(점선 바탕)
    await drop();
    await expect.poll(() => f.patches).toEqual([{id: D, parent: P, folder: F}]);
    await expect(tog(pane, P)).toHaveAttribute('aria-expanded', 'true'); // 놓은 노트가 보이게 펼침
    await expect(noteIn(pane, D)).toBeVisible();
    await expect(page.locator('.kptu-toast, [role="status"]').filter({hasText: '안으로 옮겼어요'}).first()).toBeVisible();
    await page.locator('button', {hasText: '되돌리기'}).first().click();
    await expect.poll(() => f.patches.at(-1)).toEqual({id: D, parent: null, folder: F});
    expect(f.errors).toEqual([]);
  });

  test('하위 노트를 폴더(\'폴더 없음\')에 놓으면 상위에서 빠져 그 폴더의 맨 위 노트로', async ({page}) => {
    const f = await fixture(page, 1280);
    await tree(page).locator(`[data-nx-folder="${F}"] .ft-main`).click();
    const pane = rowsBox(page);
    await tog(pane, P).click();
    const drop = await mouseDrag(page, noteIn(pane, C).locator('[data-note-row]'), tree(page).locator('[data-nx-outside]'));
    await drop();
    await expect.poll(() => f.patches).toEqual([{id: C, parent: null, folder: null}]);
    await expect(noteIn(pane, C)).toHaveCount(0);
    expect(f.errors).toEqual([]);
  });

  test('자기 아래·세 단계를 넘는 곳은 놓을 표시가 없고 서버에 보내지 않는다', async ({page}) => {
    const f = await fixture(page, 1280, {grand: true});
    await tree(page).locator(`[data-nx-folder="${F}"] .ft-main`).click();
    const pane = rowsBox(page);
    await tog(pane, P).click(); await tog(pane, C).click();
    await expect(noteIn(pane, G)).toBeVisible();
    // 상위 노트를 자기 하위의 하위 위로
    let drop = await mouseDrag(page, noteIn(pane, P).locator('[data-note-row]'), noteIn(pane, G));
    await expect(noteIn(pane, G)).not.toHaveClass(/nx-drop/);
    await drop();
    // 하위가 있는 노트(C: 높이 2)를 셋째 단계가 되는 자리(G 아래 = 4단계)로 — 다른 노트 D를 G 아래로는 세 단계를 넘는다
    drop = await mouseDrag(page, noteIn(pane, D).locator('[data-note-row]'), noteIn(pane, G));
    await expect(noteIn(pane, G)).not.toHaveClass(/nx-drop/);
    await drop();
    await page.waitForTimeout(300);
    expect(f.patches).toEqual([]);
    expect(f.errors).toEqual([]);
  });

  test('하위 노트를 열고 뒤로가기 하면 펼친 목록 그대로', async ({page}) => {
    const f = await fixture(page, 1280);
    await tree(page).locator(`[data-nx-folder="${F}"] .ft-main`).click();
    const pane = rowsBox(page);
    await tog(pane, P).click();
    await noteIn(pane, C).locator('[data-note-row]').click();
    await expect(page.locator('[data-note-detail] [data-basket-read-text]')).toContainText('하위 시험 노트 본문');
    await page.evaluate(() => history.back());
    await expect(page.locator('[data-note-detail]')).toBeHidden();
    await expect(noteIn(rowsBox(page), C)).toBeVisible();
    await expect(tog(rowsBox(page), P)).toHaveAttribute('aria-expanded', 'true');
    expect(f.errors).toEqual([]);
  });
});

for (const [name, width] of [['폰 412', 412], ['폴드 884', 884]]) test.describe(`NTR1 노트 나무 — ${name}`, () => {
  test.use({hasTouch: true});
  test('▸ 누르면 그 자리에서 펼침, 꾹 눌러 끌어 다른 노트 가운데에 놓으면 그 노트 안으로', async ({page}) => {
    const f = await fixture(page, width);
    const wide = width >= 600;
    if (wide) await tree(page).locator(`[data-nx-folder="${F}"] .ft-main`).tap();
    else await rowsBox(page).locator(`[data-nx-folder="${F}"] .ft-main`).tap();
    const box = rowsBox(page);
    await expect(tog(box, P)).toBeVisible();
    await tog(box, P).tap();
    await expect(noteIn(box, C)).toBeVisible();
    await expect(page.locator('[data-note-detail]')).toBeHidden();
    await tog(box, P).tap();
    await expect(noteIn(box, C)).toHaveCount(0);
    let marked = null;
    await touchDrag(page, noteIn(box, D).locator('[data-note-row]'), noteIn(box, P).locator('[data-note-row]'), {before: async () => { marked = await noteIn(box, P).evaluate(el => el.classList.contains('nx-drop')); }});
    expect(marked).toBe(true); // 가운데 = 그 노트 안으로(점선 바탕)
    await expect.poll(() => f.patches).toEqual([{id: D, parent: P, folder: F}]);
    await expect(noteIn(box, D)).toBeVisible();
    await expect(tog(box, P)).toHaveAttribute('aria-expanded', 'true');
    expect(f.errors).toEqual([]);
  });

  // 재발 방지 점검표 RC2-14(docs/design/regression-checklist.md, 요청 #4207, D3): 막힌 곳(세 단계를 넘는 셋째 노트 가운데)에 놓았을 때
  // 안내가 뜬다면 막힌 까닭(단계)과 맞는 글이어야 한다 — 다른 까닭('수정한 날 순…순서는 바꿀 수 없어요')을 말하지 않는다. 서버에는 보내지 않는다.
  // 끄는 동안·놓은 뒤 새로 붙는 글을 모두 모아 본다(끄는 조각 글자 포함 — 그 글자는 까닭 글이 아니라 걸리지 않는다).
  test('RC2-14 세 단계를 넘는 곳에 놓으면 안내 글이 막힌 까닭과 맞다', async ({page}) => {
    const f = await fixture(page, width, {grand: true});
    if (width >= 600) await tree(page).locator(`[data-nx-folder="${F}"] .ft-main`).tap();
    else await rowsBox(page).locator(`[data-nx-folder="${F}"] .ft-main`).tap();
    const box = rowsBox(page);
    await tog(box, P).tap();
    await tog(box, C).tap();
    await expect(noteIn(box, G)).toBeVisible();
    await page.evaluate(() => {
      window.__rc214 = [];
      new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) { const t = (n.textContent || '').trim(); if (t && t.length < 120 && !window.__rc214.includes(t)) window.__rc214.push(t); } })
        .observe(document.body, {subtree: true, childList: true, characterData: true});
    });
    const before = await page.evaluate(() => [...document.querySelectorAll('[role=status],[role=alert],[aria-live]')].map(e => e.textContent.trim()));
    await touchDrag(page, noteIn(box, D).locator('[data-note-row]'), noteIn(box, G).locator('[data-note-row]'));
    await page.waitForTimeout(600);
    const said = (await page.evaluate(() => window.__rc214)).filter(t => !before.includes(t));
    for (const t of said) expect(t, '막힌 까닭과 다른 안내').not.toMatch(/수정한 날|순서는 바꿀 수 없/);
    expect(f.patches).toEqual([]);
    expect(f.errors).toEqual([]);
  });
});

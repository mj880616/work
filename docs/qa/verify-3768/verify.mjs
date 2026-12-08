// V90-VF5 검증 스크립트(코드 고치기 아님): PR #3768 사업 보고 글 칸. 합성 자료만 쓴다.
// 사용: node verify.mjs <BASE> <label: before|after> <outdir>
import {expect} from '@playwright/test';
import {chromium} from '/opt/npm-tools/node_modules/playwright/index.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

const [BASE, LABEL, OUT] = process.argv.slice(2);
const H = '/home/claude/after/tests/app-e2e/helpers/';
const {signInWithSession} = await import(pathToFileURL(H + 'session-login.mjs'));
const {openMeetingResult} = await import(pathToFileURL(H + 'meeting-open.mjs'));
const {finger} = await import(pathToFileURL(H + 'finger.mjs'));
const {edCmd, edFlatOrder} = await import(pathToFileURL(H + 'ed-tools.mjs'));
fs.mkdirSync(OUT, {recursive: true});

const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const MEETING = {id: 'meeting-1', workspace_id: 'ws', title: '합성 운영 회의', series_name: '합성 운영 회의', meeting_at: '2026-10-10T10:00:00Z',
  transcript_text: '합성 위 문단 첫 줄\n\n합성 위 문단 둘째 줄', notes: '', transcript_doc: null, notes_doc: null, created_by: 'owner', updated_at: '2026-10-10T10:00:00Z'};
// 사용자가 겪은 모양(합성): 표 하나(칸 안 굵은 제목 + '1) …' 번호 줄 여러 개 + 빈 줄) + 둘째 칸 [..] 줄 + 위 문단·빈 줄.
const PASTE = '<table><tr><td><p><strong>합성 안건</strong></p><p>1) 첫째 항목</p><p>2) 둘째 항목</p><p>3) 셋째 항목</p><p><br></p></td>'
  + '<td><p>[합성] 알림 줄</p><p>[합성] 둘째 알림</p></td></tr></table><p>합성 끝 줄</p>';
const MARKS = /&nbsp;|\\[-\[\]().*#_]|\| \*\*|\*\*/;
const NEED = ['합성 위 문단 첫 줄', '합성 위 문단 둘째 줄', '합성 안건', '1) 첫째 항목', '2) 둘째 항목', '3) 셋째 항목', '[합성] 알림 줄', '[합성] 둘째 알림', '합성 끝 줄'];

const results = {label: LABEL, base: BASE, dev: {}};
const log = (dev, name, pass, detail) => { (results.dev[dev] ||= {checks: []}).checks.push({name, pass, detail}); console.log(`[${LABEL} ${dev}] ${pass ? 'OK  ' : 'FAIL'} ${name}${detail ? ' — ' + String(detail).slice(0, 300) : ''}`); };
async function step(dev, name, fn) { try { const r = await fn(); log(dev, name, r?.pass ?? true, r?.detail); return r; } catch (e) { log(dev, name, false, 'ERR ' + e.message.split('\n')[0]); return null; } }

const browser = await chromium.launch();

async function boot(width, meeting = {}) {
  const phone = width <= 760;
  const ctx = await browser.newContext({viewport: {width, height: phone ? 900 : 860}, deviceScaleFactor: phone ? 2 : 1, locale: 'ko-KR', timezoneId: 'Asia/Seoul', hasTouch: phone, isMobile: false});
  const page = await ctx.newPage();
  if (phone) await finger(page);
  const state = {meeting: {...MEETING, ...meeting}, writes: [], errors: [], page, ctx, width, phone};
  page.on('pageerror', e => state.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') state.errors.push(m.text()); });
  await page.route(`${SB}/**`, async route => {
    const req = route.request(), url = new URL(req.url()), p = url.pathname;
    const ok = data => route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify(data)});
    if (req.method() !== 'GET' && req.method() !== 'OPTIONS' && req.method() !== 'HEAD' && p.startsWith('/rest/v1/')) {
      let body = null; try { body = req.postDataJSON(); } catch {}
      state.writes.push({method: req.method(), path: p, body});
    }
    if (p === '/auth/v1/token') return ok({access_token: 'test-access', refresh_token: 'test-refresh', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, user: {id: 'owner'}});
    if (p === '/auth/v1/user') return ok({id: 'owner', email: 'owner@example.org'});
    if (p === '/rest/v1/app_workspace_members') return ok([{workspace_id: 'ws', user_id: 'owner', role: 'owner', workspace: {id: 'ws', name: '테스트'}}]);
    if (p === '/rest/v1/app_workspaces') return ok([{id: 'ws', name: '테스트'}]);
    if (p === '/rest/v1/app_meetings') {
      const flip = v => Array.isArray(v) ? v.map(flip) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).reverse().map(k => [k, flip(v[k])])) : v;
      if (req.method() === 'PATCH') { const body = req.postDataJSON(); Object.assign(state.meeting, body, {updated_at: new Date().toISOString()}); }
      return ok([flip(state.meeting)]);
    }
    if (p === '/functions/v1/google-calendar') return ok({connected: false, enabled: false, selected: [], calendars: [], events: []});
    if (p === '/functions/v1/google-tasks') return ok({tasks: []});
    if (p.startsWith('/rest/v1/rpc/')) return ok(null);
    return ok([]);
  });
  await page.goto(`${BASE}/app/login/?return=${encodeURIComponent(BASE + '/app/?view=meetings')}`);
  await signInWithSession(page, 'owner@example.org');
  await expect(page.locator('#appView')).toHaveClass(/kptu-ui-ready/, {timeout: 20000});
  return state;
}
async function press(s, locator) {
  await locator.scrollIntoViewIfNeeded();
  if (!s.phone) { await locator.click(); return; }
  const b = await locator.boundingBox(), cdp = await s.page.context().newCDPSession(s.page), pt = [{x: b.x + b.width / 2, y: b.y + b.height / 2, id: 0}];
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: pt});
  await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await cdp.detach();
}
async function openEdit(s) {
  await openMeetingResult(s.page, 'meeting-1');
  const modal = s.page.locator('#meetingRoundDetailModal');
  await press(s, modal.locator('#mrdMore'));
  await press(s, modal.locator('#mrdMoreMenu [data-mrd-more="edit"]'));
  await expect(modal.locator('#mrdEditor')).toBeVisible();
  return modal;
}
const shots = [];
async function shot(s, dev, nn, slug, target) {
  const file = `${LABEL}-${dev}-${nn}-${slug}.png`;
  if (target) await target.scrollIntoViewIfNeeded().catch(() => {});
  await s.page.waitForTimeout(350);
  await s.page.screenshot({path: path.join(OUT, file)});
  shots.push(file);
}
const tableShape = scope => scope.evaluate(root => [...root.querySelectorAll('table')].map(t => [...t.querySelectorAll('td,th')].map(c => [...c.querySelectorAll('p,li')].map(p => (p.querySelector('strong') ? '**' : '') + p.textContent.trim()))));
const blankCount = scope => scope.evaluate(root => [...root.querySelectorAll('p')].filter(p => !p.textContent.trim() && !p.closest('td,th')).length);
const cellBlank = scope => scope.evaluate(root => [...root.querySelectorAll('td p,th p')].filter(p => !p.textContent.trim()).length);
const strayBracket = scope => scope.evaluate(root => [...root.querySelectorAll('p,li,div')].filter(n => !n.querySelector('p,li,div,table') && n.textContent.trim().startsWith('[') && !n.closest('td,th')).map(n => n.textContent.trim()));
const paste = (loc, html) => loc.evaluate((el, html) => { el.focus(); const dt = new DataTransfer(); dt.setData('text/html', html); dt.setData('text/plain', ''); el.dispatchEvent(new ClipboardEvent('paste', {clipboardData: dt, bubbles: true, cancelable: true})); }, html);

// ───────── ①②③ 큰 창 → 작은 칸 → 저장 → 보기 → 다시 열기
async function flowBig(width) {
  const dev = width <= 760 ? 'phone' : 'pc';
  const s = await boot(width);
  const page = s.page;
  const modal = await openEdit(s);
  const after = LABEL === 'after';
  const small = after ? modal.locator('.record-doc[data-record-doc="mrdEditTranscript"]') : modal.locator('#mrdEditTranscript');
  const smallText = async () => after ? small.locator('.ed-input').innerText() : small.inputValue();
  await shot(s, dev, '01', 'edit-open', small);
  await press(s, modal.locator('.record-big-head').filter({has: page.locator('#mrdEditTextLabel')}).locator('.record-big-write'));
  const win = page.locator('#edWindow');
  await expect(win).toBeVisible();
  const big = win.locator('.ed-input');
  await expect(big).toContainText('합성 위 문단 첫 줄');
  await big.click(); await page.keyboard.press('Control+End'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await paste(big, PASTE);
  await expect(big.locator('table td')).toHaveCount(2);
  const bigShape = await tableShape(big);
  const bigBlank = await blankCount(big), bigCellBlank = await cellBlank(big);
  log(dev, '큰 창 모양(표 칸 안 줄·빈 줄)', true, JSON.stringify(bigShape) + ` 표 밖 빈 줄 ${bigBlank}, 칸 안 빈 줄 ${bigCellBlank}`);
  await shot(s, dev, '02', 'big-window', null);
  await press(s, win.locator('[data-edw-save]'));
  await expect(win).toBeHidden();
  // ① 작은 칸
  await step(dev, '① 작은 칸: 기호(&nbsp;·\\-·| ** |) 없음', async () => {
    const t = await smallText();
    return {pass: !MARKS.test(t), detail: JSON.stringify(t.slice(0, 220))};
  });
  if (after) {
    await step(dev, '① 작은 칸 모양 = 큰 창 모양(표 칸 안 줄 그대로)', async () => {
      const sh = await tableShape(small.locator('.ed-input'));
      return {pass: JSON.stringify(sh) === JSON.stringify(bigShape), detail: JSON.stringify(sh)};
    });
    await step(dev, '① 작은 칸 빈 줄 수(표 밖·칸 안) ≥ 큰 창', async () => {
      const a = await blankCount(small.locator('.ed-input')), b = await cellBlank(small.locator('.ed-input'));
      return {pass: a >= bigBlank && b >= bigCellBlank, detail: `표 밖 ${a}/${bigBlank}, 칸 안 ${b}/${bigCellBlank}`};
    });
  }
  await shot(s, dev, '03', 'small-after-big-save', small);
  // ② 사업 보고 저장
  await press(s, modal.locator('#mrdSaveEdit'));
  await expect(modal.locator('#mrdEditor')).toBeHidden({timeout: 15000});
  const patch = s.writes.filter(w => w.method === 'PATCH' && w.path === '/rest/v1/app_meetings').at(-1)?.body || {};
  results.dev[dev].patch = patch;
  const view = modal.locator('#mrdResult');
  await shot(s, dev, '04', 'view-after-save', view);
  await step(dev, '② 보기: 표 칸 2개, 칸 안 줄이 뭉치지 않음', async () => {
    const sh = await tableShape(view);
    return {pass: after ? JSON.stringify(sh) === JSON.stringify(bigShape) : JSON.stringify(sh) === JSON.stringify(bigShape), detail: JSON.stringify(sh)};
  });
  await step(dev, '② 보기: [..]로 시작하는 줄이 표 밖으로 떨어지지 않음', async () => {
    const st = await strayBracket(view);
    return {pass: st.length === 0, detail: '표 밖 [ 줄: ' + JSON.stringify(st)};
  });
  await step(dev, '② 보기: 기호 노출 없음', async () => {
    const t = await view.innerText();
    return {pass: !MARKS.test(t), detail: JSON.stringify(t.slice(0, 220))};
  });
  await step(dev, '② 보기: 둘째 칸 [..] 줄이 가운데 정렬 아님', async () => {
    const al = await view.locator('td').nth(1).evaluate(td => getComputedStyle(td.querySelector('p') || td).textAlign);
    return {pass: al !== 'center', detail: al};
  });
  await step(dev, '② 저장 본문: 서식 문서(transcript_doc ed1) + 글자 함께', async () => {
    const hasDoc = patch.transcript_doc?.v === 'ed1';
    return {pass: after ? hasDoc && typeof patch.transcript_text === 'string' : true, detail: `keys=${Object.keys(patch).join(',')}; doc=${hasDoc}`};
  });
  // ⑥ 글자 칸
  await step(dev, '⑥ 글자 칸(transcript_text)에 같은 내용 남음', async () => {
    const t = String(patch.transcript_text || '');
    const clean = t.replace(/\\([\-\[\]().*#_])/g, '$1');
    const miss = NEED.filter(n => !clean.includes(n));
    return {pass: miss.length === 0, detail: miss.length ? '빠진 글: ' + JSON.stringify(miss) : '9개 글 모두 있음'};
  });
  // ③ 다시 열기
  await press(s, modal.locator('#mrdMore'));
  await press(s, modal.locator('#mrdMoreMenu [data-mrd-more="edit"]'));
  await expect(modal.locator('#mrdEditor')).toBeVisible();
  await page.waitForTimeout(500);
  await shot(s, dev, '05', 'reopen-edit', small);
  await step(dev, '③ 다시 열어도 같음', async () => {
    if (after) {
      const sh = await tableShape(small.locator('.ed-input'));
      return {pass: JSON.stringify(sh) === JSON.stringify(bigShape) && !MARKS.test(await smallText()), detail: JSON.stringify(sh)};
    }
    const t = await smallText();
    return {pass: !MARKS.test(t), detail: JSON.stringify(t.slice(0, 220))};
  });
  results.dev[dev].transcript_text = patch.transcript_text;
  results.dev[dev].errors = [...s.errors];
  await step(dev, '화면 오류(pageerror·console.error) 없음', async () => ({pass: s.errors.length === 0, detail: s.errors.slice(0, 3).join(' | ')}));
  await s.ctx.close();
}

// ───────── ④ 작은 서식 줄(굵게·목록·빈 줄) + ⑦ 줄 모양 비교
async function flowBar(width) {
  const dev = width <= 760 ? 'phone' : 'pc';
  const phone = width <= 760;
  const s = await boot(width, {transcript_text: ''});
  const page = s.page;
  const modal = await openEdit(s);
  if (LABEL !== 'after') { await s.ctx.close(); return; }
  const small = modal.locator('.record-doc[data-record-doc="mrdEditTranscript"]');
  const input = small.locator('.ed-input');
  await expect(input).toBeVisible();
  const MEASURE = el => { const barEl = el.closest('.ed-bar') || el, tools = barEl.querySelector('.ed-tools');
    const btns = [...tools.querySelectorAll(':scope > button')].filter(b => b.offsetParent);
    const vis = b => { const c = getComputedStyle(b); return !(c.borderTopWidth === '0px' || c.borderTopStyle === 'none' || c.borderTopColor === 'rgba(0, 0, 0, 0)'); };
    return {bar: Math.round(barEl.getBoundingClientRect().height * 10) / 10, tools: Math.round(tools.getBoundingClientRect().height * 10) / 10, n: btns.length,
      btnH: [...new Set(btns.map(b => Math.round(b.getBoundingClientRect().height)))], visibleBorder: btns.filter(vis).map(b => (b.getAttribute('aria-label') || b.textContent.trim().slice(0, 6)) + '|' + b.className),
      bgFilled: btns.filter(b => getComputedStyle(b).backgroundColor !== 'rgba(0, 0, 0, 0)' && b.getAttribute('aria-pressed') !== 'true' && b.getAttribute('aria-expanded') !== 'true').length,
      font: getComputedStyle(btns[0]).fontSize, barCls: barEl.className, cls: tools.className}; };
  const bar = await small.locator('.ed-bar .ed-tools').evaluate(MEASURE);
  await shot(s, dev, '06', 'small-bar-empty', small);
  await press(s, input);
  await page.keyboard.type('합성 굵은 줄');
  await page.keyboard.press('Shift+Home');
  if (phone) await edCmd(small, 'strong'); else await page.getByRole('toolbar', {name: '글자 서식'}).getByRole('button', {name: '굵게', exact: true}).click();
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await page.keyboard.type('합성 목록 줄');
  await edCmd(small, 'bullet');
  const first = small.locator('.ed-bullet-menu button').first();
  if (await first.isVisible()) await first.click();
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');   // 목록 빠져나옴
  await page.keyboard.type('합성 문단 줄');
  await page.keyboard.press('Enter'); await page.keyboard.press('Enter');   // 빈 줄
  await page.keyboard.type('합성 마지막 줄');
  await shot(s, dev, '07', 'small-bar-typed', small);
  await step(dev, '④ 굵게·목록 됨', async () => {
    const strong = await input.locator('strong').allInnerTexts(), li = await input.locator('ul li').allInnerTexts();
    return {pass: strong.includes('합성 굵은 줄') && li.includes('합성 목록 줄'), detail: `굵게=${JSON.stringify(strong)} 목록=${JSON.stringify(li)}`};
  });
  await step(dev, '④ Enter 두 번 = 빈 줄이 칸에 남음', async () => {
    const kids = await input.evaluate(el => [...el.children].map(n => n.tagName + ':' + n.textContent.trim()));
    const hasBlank = kids.some((k, i) => k === 'P:' && kids[i - 1] && kids[i + 1] && kids[i + 1] !== 'P:');
    return {pass: hasBlank, detail: JSON.stringify(kids)};
  });
  await press(s, modal.locator('#mrdSaveEdit'));
  await expect(modal.locator('#mrdEditor')).toBeHidden({timeout: 15000});
  const patch = s.writes.filter(w => w.method === 'PATCH' && w.path === '/rest/v1/app_meetings').at(-1)?.body || {};
  results.dev[dev].barPatchText = patch.transcript_text;
  const view = modal.locator('#mrdResult');
  await shot(s, dev, '08', 'bar-view', view);
  await step(dev, '④ 저장 뒤 보기: 굵게·목록·빈 줄 같음', async () => {
    const kids = await view.evaluate(el => [...el.children].map(n => n.tagName + ':' + n.textContent.trim()));
    const strong = await view.locator('strong').allInnerTexts();
    return {pass: strong.includes('합성 굵은 줄') && (await view.locator('ul li').count()) === 1, detail: JSON.stringify(kids) + ' 글자=' + JSON.stringify(patch.transcript_text)};
  });
  // ⑦ 작은 서식 줄 vs 노트와 같은 편집줄(큰 창)
  await press(s, modal.locator('#mrdMore')); await press(s, modal.locator('#mrdMoreMenu [data-mrd-more="edit"]'));
  await expect(modal.locator('#mrdEditor')).toBeVisible();
  const smallOrder = await edFlatOrder(small);
  await press(s, modal.locator('.record-big-head').filter({has: page.locator('#mrdEditTextLabel')}).locator('.record-big-write'));
  const win = page.locator('#edWindow'); await expect(win).toBeVisible();
  const winBar = await win.locator('.ed-bar .ed-tools').evaluate(MEASURE);
  const winOrder = await edFlatOrder(win);
  await shot(s, dev, '09', 'big-window-bar', null);
  await step(dev, '⑦ 작은 줄 = 노트 편집줄과 같은 부품(같은 단추 순서·같은 클래스)', async () => {
    const same = JSON.stringify(smallOrder) === JSON.stringify(winOrder) && bar.cls === winBar.cls && bar.barCls === winBar.barCls;
    return {pass: same, detail: `작은 ${JSON.stringify(smallOrder)} / 큰창 ${JSON.stringify(winOrder)}; class ${bar.cls} vs ${winBar.cls}`};
  });
  await step(dev, '⑦ 작은 줄 콤팩트·테두리 없음·바탕 투명(노트 편집줄과 같은 단추 28px)', async () => {
    return {pass: bar.bar < 44 && bar.btnH.every(h => h === 28) && bar.visibleBorder.length === 0 && bar.bgFilled === 0, detail: `작은 줄 ${bar.bar}px(도구 ${bar.tools}px)/단추 ${JSON.stringify(bar.btnH)}/테두리 있는 단추 ${JSON.stringify(bar.visibleBorder)}/바탕 있는 단추 ${bar.bgFilled}; 큰 창 줄 ${winBar.bar}px(도구 ${winBar.tools}px)/단추 ${JSON.stringify(winBar.btnH)}`};
  });
  results.dev[dev].bar = {small: bar, big: winBar};
  await step(dev, '화면 오류 없음(④⑦)', async () => ({pass: s.errors.length === 0, detail: s.errors.slice(0, 3).join(' | ')}));
  await s.ctx.close();
}

// ───────── ⑤ 옛 마크다운 기록
async function flowOld(width) {
  const dev = width <= 760 ? 'phone' : 'pc';
  const old = '## 합성 머리\n\n- 합성 하나\n- 합성 둘\n\n| 칸 | 값 |\n| --- | --- |\n| 가 | 나 |\n\n합성 옛 문단';
  const s = await boot(width, {transcript_text: old, notes: '**합성 특이** 옛 글'});
  const page = s.page;
  const modal = page.locator('#meetingRoundDetailModal');
  await openMeetingResult(page, 'meeting-1');
  const view = modal.locator('#mrdResult');
  await expect(view.locator(':is(h1,h2,h3)')).toHaveText('합성 머리');
  await shot(s, dev, '10', 'old-view', view);
  await step(dev, '⑤ 옛 기록 보기: 머리·목록·표 그대로', async () => {
    const li = await view.locator('ul li').allInnerTexts(), td = await view.locator('table td').count();
    return {pass: li.length === 2 && td === 2, detail: `목록 ${JSON.stringify(li)}, 표 칸 ${td}`};
  });
  await step(dev, '⑤ 옛 기록 보기: 기호 노출 없음', async () => ({pass: !/\*\*|\| ---|^## /m.test(await modal.locator('#mrdView').innerText()), detail: ''}));
  await press(s, modal.locator('#mrdMore')); await press(s, modal.locator('#mrdMoreMenu [data-mrd-more="edit"]'));
  await expect(modal.locator('#mrdEditor')).toBeVisible();
  const after = LABEL === 'after';
  const small = after ? modal.locator('.record-doc[data-record-doc="mrdEditTranscript"]') : modal.locator('#mrdEditTranscript');
  await page.waitForTimeout(500);
  await shot(s, dev, '11', 'old-edit', small);
  if (after) await step(dev, '⑤ 옛 기록 고치기: 같은 글이 서식으로 열림', async () => {
    const h = await small.locator('.ed-input :is(h1,h2,h3)').allInnerTexts(), li = await small.locator('.ed-input ul li').allInnerTexts(), td = await small.locator('.ed-input table td').count();
    return {pass: h[0] === '합성 머리' && li.length === 2 && td === 2, detail: `머리 ${JSON.stringify(h)} 목록 ${JSON.stringify(li)} 표칸 ${td}`};
  });
  await press(s, modal.locator('#mrdSaveEdit'));
  await expect(modal.locator('#mrdEditor')).toBeHidden({timeout: 15000});
  const patches = s.writes.filter(w => w.method === 'PATCH' && w.path === '/rest/v1/app_meetings').map(w => w.body);
  await step(dev, '⑤ 고친 것 없이 저장: 글자 그대로(옛 글 안 깨짐)', async () => {
    const bad = patches.filter(b => 'transcript_text' in b && b.transcript_text !== old);
    return {pass: bad.length === 0, detail: `PATCH ${patches.length}건, 달라진 글자 ${bad.length}건 ` + (bad[0] ? JSON.stringify(bad[0].transcript_text.slice(0, 120)) : '')};
  });
  await expect(view.locator(':is(h1,h2,h3)')).toHaveText('합성 머리');
  await step(dev, '⑤ 저장 뒤 보기 회귀 없음', async () => ({pass: (await view.locator('ul li').count()) === 2 && (await view.locator('table td').count()) === 2, detail: ''}));
  await step(dev, '화면 오류 없음(⑤)', async () => ({pass: s.errors.length === 0, detail: s.errors.slice(0, 3).join(' | ')}));
  await s.ctx.close();
}


// ───────── 사업 보고 만들기 창(#meetingModal): 큰 창 표 → 작은 칸
async function flowCreate(width) {
  const dev = width <= 760 ? 'phone' : 'pc';
  const s = await boot(width);
  const page = s.page, after = LABEL === 'after';
  await press(s, page.locator('#newMeetingBtn')); await press(s, page.locator('#bizAddMenu [data-report-new]'));
  const sheet = page.locator('#reportKindSheet'); await expect(sheet).toBeVisible();
  await press(s, sheet.locator('[data-sheet-value="meeting"]'));
  const modal = page.locator('#meetingModal'); await expect(modal).toBeVisible();
  const small = after ? modal.locator('.record-doc[data-record-doc="meetingTranscript"]') : modal.locator('#meetingTranscript');
  await page.waitForTimeout(700);
  await shot(s, dev, '13', 'create-open', small);
  await press(s, modal.locator('.record-big-write').first());
  const win = page.locator('#edWindow'); await expect(win).toBeVisible();
  const big = win.locator('.ed-input'); await big.click();
  await page.keyboard.type('합성 위 문단'); await page.keyboard.press('Enter'); await page.keyboard.press('Enter');
  await paste(big, PASTE); await expect(big.locator('table td')).toHaveCount(2);
  await press(s, win.locator('[data-edw-save]')); await expect(win).toBeHidden();
  await shot(s, dev, '14', 'create-small-after-big-save', small);
  await step(dev, '만들기 창 작은 칸: 기호(&nbsp;·\\-·| ** |) 없음 + 표 모양', async () => {
    const t = after ? await small.locator('.ed-input').innerText() : await small.inputValue();
    const sh = after ? JSON.stringify(await tableShape(small.locator('.ed-input'))) : '(글자 칸)';
    return {pass: !MARKS.test(t) && (!after || sh.includes('1) 첫째 항목')), detail: sh + ' ' + JSON.stringify(t.slice(0, 160))};
  });
  await step(dev, '화면 오류 없음(만들기 창)', async () => ({pass: s.errors.length === 0, detail: s.errors.slice(0, 3).join(' | ')}));
  await s.ctx.close();
}

for (const width of [1280, 412]) {
  const dev = width <= 760 ? 'phone' : 'pc';
  for (const [n, f] of [['큰 창 흐름', flowBig], ['작은 서식 줄', flowBar], ['옛 기록', flowOld], ['만들기 창', flowCreate]].filter(([n]) => !process.env.ONLY || n === process.env.ONLY)) {
    try { await f(width); } catch (e) { log(dev, `${n} 중단`, false, e.message.split('\n').slice(0, 3).join(' ')); }
  }
}
results.shots = shots;
fs.writeFileSync(path.join(OUT, `${LABEL}-result${process.env.ONLY ? '-' + process.env.ONLY.replace(/\s/g, '') : ''}.json`), JSON.stringify(results, null, 1));
await browser.close();
const fails = Object.entries(results.dev).flatMap(([d, v]) => v.checks.filter(c => !c.pass).map(c => `${d}: ${c.name}`));
console.log(`\n=== ${LABEL}: 실패 ${fails.length}건`); fails.forEach(f => console.log(' -', f));

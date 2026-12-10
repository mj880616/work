// V93-PF1(요청 3880): [조직·사업] 세 탭(조직 관리 team · 사업 관리 meetings · 주간 보고 weekly) 열기 속도 측정.
// CI 검사 묶음(tests/app-e2e)에 들어가지 않는다 — 숫자만 출력(화면 이름·밀리초·요청 수·KB). 지키는 시험은 tests/app-e2e/org-biz-tabs-speed.spec.mjs.
// 흉내 서버: 자료 양은 scripts/perf/org-biz-data.mjs(조직 40·사업 45·회의 320·보고 480…), 요청마다 서버 왕복 PERF_LATENCY(기본 120ms)·Edge PERF_FN_LATENCY(400ms).
// 실행: python3 tests/app-e2e/helpers/static-server.py 8123 & 를 띄운 뒤
//   PERF_RUNS=5 PERF_PROFILES=pc,phone,slow3g npx playwright test scripts/perf/org-biz-tabs.spec.mjs --workers=1 --reporter=line
// 한 판(run): 새 쪽에서 홈을 열고 쉬는 틈 미리 받기가 끝난 뒤 → 조직 → 사업 → 주간 보고(각 첫 열기) → 조직 → 사업 → 주간 보고(다시 열기).
// 잰 값: shown(누름 → 칸이 보임 kptu:view-changed), ready(누름 → 칸 안 기다림 표시가 마지막으로 다 사라짐), settled(누름 → 칸 안 마지막 바뀜, 그 뒤 1.2초 조용), 자료 요청 수, 차례 길이,
//        받은 자료 KB, 새로 받은 JS 파일 수·KB, 그리기 횟수(칸 안이 바뀐 화면 그림 수).
import { test } from '@playwright/test';
import { openHome } from '../../tests/app-e2e/helpers/home-entry.mjs';
import { testOrigin } from '../../tests/app-e2e/helpers/test-origin.mjs';
import { installOrgBizServer, chainDepth } from './org-biz-data.mjs';

const allProfiles = {
  pc: { viewport: { width: 1280, height: 860 }, net: null, cpu: 1 },
  phone: { viewport: { width: 412, height: 915 }, net: { latency: 150, downloadThroughput: 9e6 / 8, uploadThroughput: 1.5e6 / 8 }, cpu: 4 },
  slow3g: { viewport: { width: 412, height: 915 }, net: { latency: 400, downloadThroughput: 500e3 / 8, uploadThroughput: 500e3 / 8 }, cpu: 4 },
};
const profiles = Object.entries(allProfiles).filter(([k]) => (process.env.PERF_PROFILES || 'pc,phone').split(',').includes(k));
const runs = Number(process.env.PERF_RUNS || 3);
const latency = Number(process.env.PERF_LATENCY || 120), fnLatency = Number(process.env.PERF_FN_LATENCY || 400);
const label = process.env.PERF_LABEL || 'now';
const PANEL = { team: 'teamView', meetings: 'meetingsView', weekly: 'homeView' };
const STEPS = [['team', 'first'], ['meetings', 'first'], ['weekly', 'first'], ['team', 'again'], ['meetings', 'again'], ['weekly', 'again']];
const isJs = url => { try { const u = new URL(url); return u.origin === testOrigin && /\.m?js$/.test(u.pathname); } catch { return false; } };
const pct = (values, p) => { const s = [...values].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

async function meter(page, profile) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  if (profile.net) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...profile.net });
  if (profile.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: profile.cpu });
  const seen = new Map();
  cdp.on('Network.requestWillBeSent', e => { if (isJs(e.request.url) && !seen.has(e.requestId)) seen.set(e.requestId, 0); });
  cdp.on('Network.dataReceived', e => { if (seen.has(e.requestId)) seen.set(e.requestId, seen.get(e.requestId) + e.dataLength); });
  return { mark: () => new Set(seen.keys()), since: before => { const ids = [...seen.keys()].filter(id => !before.has(id)); return { files: ids.length, kb: Math.round(ids.reduce((n, id) => n + seen.get(id), 0) / 1024) }; } };
}

for (const [name, profile] of profiles) test(`org-biz tabs ${name}`, async ({ browser }) => {
  test.setTimeout(900000);
  const rows = [];
  for (let run = 0; run < runs; run++) {
    const context = await browser.newContext({ viewport: profile.viewport });
    const page = await context.newPage();
    await page.addInitScript(() => {
      const now = performance.now.bind(performance);
      const s = window.__perfOrgBiz = { now, changed: {}, last: 0, frames: 0, observing: null };
      window.addEventListener('kptu:view-changed', e => { s.changed[e.detail?.view] = now(); });
      let pending = false;
      s.watch = id => {
        s.observing?.disconnect(); s.last = 0; s.frames = 0;
        const el = document.getElementById(id);
        if (!el) return;
        s.observing = new MutationObserver(() => { s.last = now(); if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; s.frames++; }); } });
        s.observing.observe(el, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
        // 기다림 표시(칸 안 [data-wait])가 마지막으로 다 사라진 때 = 사람이 보는 '다 불러옴'.
        s.ready = 0; s.waiting = false; const token = s.token = {};
        const tick = () => { if (s.token !== token) return; const busy = [...el.querySelectorAll('[data-wait]')].some(n => n.checkVisibility?.() ?? !!n.offsetParent);
          if (busy) s.waiting = true; else if (s.waiting || !s.ready) { s.waiting = false; s.ready = now(); } requestAnimationFrame(tick); };
        requestAnimationFrame(tick);
      };
    });
    let log = null;
    await openHome(page, { beforeLoad: async () => { log = await installOrgBizServer(page, { latency, fnLatency }); } });
    const js = await meter(page, profile);
    await page.waitForTimeout(profile.net ? 8000 : 3000); // 쉬는 틈 미리 받기(view-loader.js warm)가 끝난 뒤 누른다
    for (const [view, kind] of STEPS) {
      const before = js.mark(); const from = log.length;
      const nodeStart = performance.now();
      const t0 = await page.evaluate(({ view, panel }) => { const s = window.__perfOrgBiz; s.changed[view] = 0; s.watch(panel); const t = s.now(); window.KPTURouter.go(view, { source: 'delegated' }); return t; }, { view, panel: PANEL[view] });
      await page.waitForFunction(v => window.__perfOrgBiz.changed[v] > 0, view, { timeout: 120000 });
      // 다 그려짐: 자료 요청이 다 끝나고 칸 안이 1.2초 동안 바뀌지 않음.
      for (;;) {
        await page.waitForTimeout(300);
        const quiet = await page.evaluate(() => { const s = window.__perfOrgBiz; return s.now() - Math.max(s.last, s.changed[window.KPTURouter.current] || 0); });
        const busy = log.slice(from).some(e => !e.end);
        if (!busy && quiet > 1200) break;
        if (performance.now() - nodeStart > 60000) break;
      }
      const t = await page.evaluate(v => { const s = window.__perfOrgBiz; return { shown: s.changed[v], last: s.last, frames: s.frames, ready: s.ready }; }, view);
      const reqs = log.slice(from).filter(e => e.end && e.start - nodeStart < (t.last - t0) + 50);
      const j = js.since(before);
      rows.push({ view, kind, shownMs: Math.round(t.shown - t0), readyMs: Math.round(Math.max(t.ready, t.shown) - t0), settledMs: Math.round(Math.max(t.last, t.shown) - t0), requests: reqs.length, chain: chainDepth(reqs), dataKB: Math.round(reqs.reduce((n, e) => n + e.bytes, 0) / 1024), jsFiles: j.files, jsKB: j.kb, frames: t.frames });
      console.log('PERF_ORGBIZ_RUN ' + JSON.stringify({ label, profile: name, run: run + 1, ...rows.at(-1) }));
      if (run === 0 && process.env.PERF_DETAIL) for (const e of reqs) console.log('PERF_ORGBIZ_REQ ' + JSON.stringify({ view, kind, t: Math.round(e.start - nodeStart), ms: Math.round(e.end - e.start), path: e.path, action: e.action, kb: Math.round(e.bytes / 1024), select: e.select.slice(0, 120) }));
    }
    await context.close();
  }
  for (const [view, kind] of STEPS) {
    const mine = rows.filter(r => r.view === view && r.kind === kind);
    const med = key => pct(mine.map(r => r[key]), 0.5), worst = key => Math.max(...mine.map(r => r[key]));
    console.log('PERF_ORGBIZ ' + JSON.stringify({ label, profile: name, view, kind, runs: mine.length, shownMed: med('shownMs'), shownMax: worst('shownMs'), readyMed: med('readyMs'), readyMax: worst('readyMs'), settledMed: med('settledMs'), settledMax: worst('settledMs'), requests: med('requests'), chain: med('chain'), dataKB: med('dataKB'), jsFiles: med('jsFiles'), jsKB: med('jsKB'), frames: med('frames') }));
  }
});

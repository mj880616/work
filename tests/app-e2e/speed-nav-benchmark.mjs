// SPEED117(요청 #4488): 홈 '오늘 일정·오늘 할 일'이 보이기까지와 아래 메뉴(폰)·왼쪽 메뉴(PC) 이동 시간을 잰다.
// 운영 서버에 접속하지 않는다. 가짜 서버(Supabase 주소를 시험 안에서 가로채 답함)에 실제와 비슷한 응답 지연을 넣는다:
//   구글 일정·할 일(google-calendar·google-tasks) 600~1500ms, 다른 서버 함수 300ms, REST(표 읽기·RPC) 250ms.
// 폰 412px은 느린 4G(왕복 150ms, 내려받기 1.6Mbps)·CPU 4배 느리게, PC 1280px은 그대로.
// 각 동작마다 ① 걸린 시간 ② 그 사이 보낸 서버 요청 수(구글·서버 함수·REST) ③ 직렬 단계 수(앞 요청이 끝난 뒤에야 시작한 요청 줄의 최대 길이,
// JS 모듈 받기와 서버 요청을 따로)를 적는다. ②·③은 기계·시간 흔들림과 상관없는 '셀 수 있는 기준'이다.
//
// 사용: 저장소 루트에서 정적 서버를 띄운 뒤(python3 tests/app-e2e/helpers/static-server.py 8123)
//   python3 tests/app-e2e/helpers/static-server.py 8125 --speed   (운영처럼 gzip·immutable)
//   node tests/app-e2e/speed-nav-benchmark.mjs [--runs=3] [--out=/tmp/speed-nav.json] [--profiles=phone,pc]
// 재는 장면은 '평소 다시 켜기'다: 한 번 앱을 열어 모든 메뉴를 한 번씩 눌러(파일이 브라우저 캐시에 남음) 둔 뒤 앱을 다시 연다
// (메모리는 비고 파일 캐시만 남은 상태 — 매일 앱을 다시 켜는 사람과 같음). 그 뒤 홈 → 메뉴 처음 누름 → 두 번째 누름을 잰다.
// 결과는 표(마크다운)로 찍고 JSON으로도 남긴다. 시험(판정)은 tests/app-e2e/speed-home-nav.spec.mjs가 한다.
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { installSpeedServer, SPEED_DELAYS } from './helpers/speed-server.mjs';
import { signInWithSession } from './helpers/session-login.mjs';
import { trackRequests, serialDepth, homeTodayShown, navTabs, tapTab, waitScreenSettled } from './helpers/speed-measure.mjs';

const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, '').split('=')));
const RUNS = Number(args.runs || 3);
const OUT = args.out || '/tmp/speed-nav.json';
// '운영처럼' 정적 서버(gzip·immutable, static-server.py --speed). 화면 시험 서버(8123)와 따로 띄운다.
const ORIGIN = args.origin || 'http://127.0.0.1:8125';
const PROFILES = {
  phone: {viewport: {width: 412, height: 915}, isMobile: true, hasTouch: true, network: {latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8}, cpu: 4},
  pc: {viewport: {width: 1280, height: 800}, isMobile: false, hasTouch: false, network: null, cpu: 1},
};
const wanted = String(args.profiles || 'phone,pc').split(',').filter(p => PROFILES[p]);

async function openContext(browser, profile) {
  const p = PROFILES[profile];
  const context = await browser.newContext({viewport: p.viewport, isMobile: p.isMobile, hasTouch: p.hasTouch, serviceWorkers: 'block', locale: 'ko-KR', timezoneId: 'Asia/Seoul'});
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  if (p.network) { await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', {offline: false, ...p.network}); }
  if (p.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', {rate: p.cpu});
  await installSpeedServer(page);
  return {context, page};
}

const round = n => Number.isFinite(n) ? Math.round(n) : null;
const median = list => { const n = list.filter(Number.isFinite).sort((a, b) => a - b); return n.length ? n[Math.floor(n.length / 2)] : null; };

async function oneRun(browser, profile) {
  const {context, page} = await openContext(browser, profile);
  const log = trackRequests(page);
  const row = {home: null, tabs: {}};
  try {
    // 데우기: 한 번 열고 모든 메뉴를 한 번씩(파일 캐시 채우기). 재지 않는다.
    // 로그인 화면을 거친다(openSignedIn은 page.route를 써서 파일 캐시를 끈다).
    await page.goto(`${ORIGIN}/app/login/?return=${encodeURIComponent(`${ORIGIN}/app/`)}`);
    await signInWithSession(page);
    await homeTodayShown(page, 60000);
    for (const name of await navTabs(page)) { if (!(await tapTab(page, name)).ok) continue; await waitScreenSettled(page, name, 20000); }
    await page.waitForTimeout(1000);
    log.mark('home');
    await page.goto(`${ORIGIN}/app/`);
    const home = await homeTodayShown(page, 30000);
    const reqs = log.since('home');
    row.home = {ms: round(home.ms), shellMs: round(home.shellMs), ...summarize(reqs)};
    // 첫 화면이 다 뜬 뒤 사람이 메뉴를 누르기까지(쉬는 틈 미리 받기가 도는 시간) 2초.
    await page.waitForTimeout(2000);
    const tabs = await navTabs(page);
    for (const round_ of ['first', 'second']) {
      for (const name of tabs) {
        log.mark(name);
        const res = await tapTab(page, name);
        const settled = res.ok ? await waitScreenSettled(page, name, 15000) : {ms: null, panel: null};
        const reqs2 = log.since(name);
        (row.tabs[name] ||= {})[round_] = {ms: round(settled.ms), panel: settled.panel, ...summarize(reqs2)};
        await page.waitForTimeout(400);
      }
    }
  } finally { await context.close(); }
  return row;
}

function summarize(reqs) {
  const api = reqs.filter(r => r.kind !== 'module');
  return {
    google: api.filter(r => r.kind === 'google').length,
    edge: api.filter(r => r.kind === 'edge').length,
    rest: api.filter(r => r.kind === 'rest').length,
    modules: reqs.filter(r => r.kind === 'module').length,
    apiDepth: serialDepth(api),
    moduleDepth: serialDepth(reqs.filter(r => r.kind === 'module')),
  };
}

const browser = await chromium.launch({headless: true});
const results = {delays: SPEED_DELAYS, runs: RUNS, profiles: {}};
try {
  for (const profile of wanted) {
    const runs = [];
    for (let i = 0; i < RUNS; i++) runs.push(await oneRun(browser, profile));
    results.profiles[profile] = runs;
  }
} finally { await browser.close(); }
writeFileSync(OUT, JSON.stringify(results, null, 2));

// 표: 중앙값(시간), 요청 수·직렬 단계는 첫 실행 값(실행마다 같아야 한다).
const lines = [];
for (const [profile, runs] of Object.entries(results.profiles)) {
  lines.push(`\n### ${profile === 'phone' ? '폰 412 (느린 4G·CPU 4배)' : 'PC 1280'} — ${runs.length}회 중앙값`);
  lines.push('| 동작 | 시간(ms) | 구글 | 서버 함수 | REST | 서버 직렬 단계 | 모듈 받기 | 모듈 직렬 단계 |');
  lines.push('|---|---:|---:|---:|---:|---:|---:|---:|');
  const h = runs.map(r => r.home);
  lines.push(`| 홈 화면 보임(빈 칸 포함) | ${median(h.map(x => x.shellMs))} | | | | | | |`);
  lines.push(`| 홈 → 오늘 일정·할 일 줄 보임 | ${median(h.map(x => x.ms))} | ${h[0].google} | ${h[0].edge} | ${h[0].rest} | ${h[0].apiDepth} | ${h[0].modules} | ${h[0].moduleDepth} |`);
  for (const name of Object.keys(runs[0].tabs)) for (const r of ['first', 'second']) {
    const cells = runs.map(x => x.tabs[name]?.[r]).filter(Boolean);
    const c = cells[0];
    lines.push(`| ${name} ${r === 'first' ? '처음' : '두 번째'} | ${median(cells.map(x => x.ms))} | ${c.google} | ${c.edge} | ${c.rest} | ${c.apiDepth} | ${c.modules} | ${c.moduleDepth} |`);
  }
}
console.log(lines.join('\n'));

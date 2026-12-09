// CI-사용지도(2026-12-09 사용자 결정, 요청 #3852 2번): main 전체 화면 시험 때 시험 파일마다 실제로 불러온 app/ 파일을 적는다.
//
// 시험 파일 889개는 '@playwright/test'를 바로 불러 공용 fixture가 없다. 그래서 시험 코드를 고치지 않고 한 곳에서 붙인다:
// workflow가 시험 실행 칸에만 NODE_OPTIONS="--require <이 파일>"과 E2E_USAGE_DIR을 준다(main push·밤 정기·수동 전체 실행만).
// E2E_USAGE_DIR이 없으면 아무것도 하지 않는다(PR 실행·로컬 실행은 그대로).
//
// 적는 것(시험 결과·통과 판정에는 손대지 않음, 기록이 실패해도 시험은 그대로 — 모든 기록은 try로 감싼다):
//   1) 브라우저 요청: 열린 브라우저 문맥(context)의 'request' 사건에서 주소 경로가 /app/…인 것 → 저장소 경로(쿼리·#·?v= 뗌).
//      어느 시험인지는 그 순간의 test.info().file(일꾼 하나는 한 번에 시험 하나만 돈다).
//   2) node 쪽 파일 읽기: fs.readFileSync·fs.readFile·fs.promises.readFile로 읽은 app/ 파일. 시험은 호출 흔적(stack)의 spec 파일, 없으면 test.info().
// node 쪽 import(시험이 app 모듈을 바로 불러 도는 시험)는 여기서 적지 않는다: module.registerHooks는 Playwright의 ESM 불러오기와
// 함께 쓰면 ERR_METHOD_NOT_IMPLEMENTED로 시험을 깨뜨렸다(Node 22 로컬 확인). 그 몫은 고르기(e2e-select.mjs)가 정적 import로 계산한다.
// 새 짝을 처음 볼 때만 일꾼 파일(usage-<pid>.jsonl)에 한 줄 덧붙인다(끝날 때 몰아 쓰지 않아 일꾼이 끝나는 방식과 상관없다).
'use strict';

const path = require('node:path');

// 주소 → 저장소 app/ 경로. app/ 밖이거나 http(s)가 아니면 ''.
function appPathOf(url) {
  let u;
  try { u = new URL(String(url)); } catch { return ''; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
  let p;
  try { p = decodeURIComponent(u.pathname); } catch { return ''; }
  p = p.replace(/^\/+/, '');
  if (!p.startsWith('app/') || p.includes('..')) return '';
  if (p.endsWith('/')) p += 'index.html';
  return p;
}

// 파일 경로(또는 file: 주소) → 저장소 상대 경로(/ 구분). 저장소 밖이면 ''.
function repoPathOf(file, root) {
  let f = String(file || '');
  if (f.startsWith('file:')) { try { f = require('node:url').fileURLToPath(f); } catch { return ''; } }
  if (!path.isAbsolute(f)) return '';
  const rel = path.relative(root, f).split(path.sep).join('/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
  return rel;
}

const SPEC = /^tests\/app-e2e\/[^/]+\.spec\.mjs$/;
// 호출 흔적에서 가장 가까운 spec 파일(저장소 상대 경로). 없으면 ''.
function specOfStack(stack, root) {
  for (const m of String(stack || '').matchAll(/(?:file:\/\/)?(\/[^\s():]+\.spec\.mjs)/g)) {
    const rel = repoPathOf(m[1], root);
    if (SPEC.test(rel)) return rel;
  }
  return '';
}

function install(dir, root = process.cwd()) {
  const fs = require('node:fs');
  try { fs.mkdirSync(dir, {recursive: true}); } catch { return false; }
  const out = path.join(dir, `usage-${process.pid}.jsonl`);
  const seen = new Set();
  const write = (key, obj) => {
    if (seen.has(key)) return;
    seen.add(key);
    try { fs.appendFileSync(out, JSON.stringify(obj) + '\n'); } catch {}
  };
  const {createRequire} = require('node:module');
  const req = createRequire(path.join(root, 'noop.js'));
  let testApi = null;
  const currentSpec = () => {
    try {
      testApi = testApi || req('@playwright/test').test;
      const rel = repoPathOf(testApi.info().file, root);
      return SPEC.test(rel) ? rel : '';
    } catch { return ''; }
  };
  const use = (spec, file) => { if (spec && file) write(`u ${spec} ${file}`, {s: spec, f: file}); };

  // 1) 브라우저 요청. 시험 fixture는 playwright[browserName].launch()로 브라우저를 열고, 문맥은 browser.newContext()로 만든다
  //    (newPage도 안에서 newContext를 부른다). 공개 객체의 prototype만 감싼다(내부 파일을 직접 부르지 않음).
  const watchContext = context => {
    try {
      context.on('request', request => {
        try { use(currentSpec(), appPathOf(request.url())); } catch {}
      });
    } catch {}
    return context;
  };
  const patchBrowser = browser => {
    try {
      const proto = Object.getPrototypeOf(browser);
      if (!proto || proto.__e2eUsage) return browser;
      const newContext = proto.newContext;
      proto.newContext = async function (...args) { return watchContext(await newContext.apply(this, args)); };
      proto.__e2eUsage = true;
    } catch {}
    return browser;
  };
  try {
    const core = req('playwright-core');
    const proto = Object.getPrototypeOf(core.chromium);
    if (proto && !proto.__e2eUsage) {
      const launch = proto.launch;
      proto.launch = async function (...args) { return patchBrowser(await launch.apply(this, args)); };
      const persistent = proto.launchPersistentContext;
      if (persistent) proto.launchPersistentContext = async function (...args) { return watchContext(await persistent.apply(this, args)); };
      const connect = proto.connect;
      if (connect) proto.connect = async function (...args) { return patchBrowser(await connect.apply(this, args)); };
      proto.__e2eUsage = true;
    }
  } catch {}

  // 2) node 쪽 파일 읽기.
  const noteRead = file => {
    try {
      const rel = typeof file === 'string' || file instanceof URL ? repoPathOf(file instanceof URL ? file.href : file, root) : '';
      if (!rel.startsWith('app/')) return;
      use(specOfStack(new Error().stack, root) || currentSpec(), rel);
    } catch {}
  };
  const wrap = (obj, name) => {
    const orig = obj[name];
    if (typeof orig !== 'function' || orig.__e2eUsage) return;
    const fn = function (file, ...rest) { noteRead(file); return orig.call(this, file, ...rest); };
    fn.__e2eUsage = true;
    obj[name] = fn;
  };
  wrap(fs, 'readFileSync');
  wrap(fs, 'readFile');
  wrap(fs.promises, 'readFile');

  return true;
}

module.exports = {appPathOf, repoPathOf, specOfStack, install};

if (process.env.E2E_USAGE_DIR && !globalThis.__e2eUsageInstalled) {
  globalThis.__e2eUsageInstalled = true;
  try { install(process.env.E2E_USAGE_DIR); } catch {}
}

// CC-현황판주소(요청 #4218): 개발 커맨드센터(CC) 현황판을 Claude 계정과 상관없이 같은 주소에서 늘 최신으로 보이게 한다.
// work.bokdoong.com/cc-board — 열 때 GitHub 공개 REST(열린 요청 이슈·열린 PR·최근 merge된 PR·현황판 이슈 #3460의 손으로 적는 절)를
// 읽어 그리고, Cache API로 5분 동안 같은 자료를 쓴다(GitHub 한도 보호). 개발 기록은 Pages 배포(pages-deploy.yml)가 main 배포 때마다
// 만든 history.json(GitHub Pages cc-board/history.json)을 1시간 캐시해 그대로 내준다.
// 공개 자료만 읽고 쓰기 동작은 없다. 토큰은 선택(Worker 비밀값 GITHUB_READ_TOKEN, 읽기 전용 fine-grained). 없어도 익명으로 동작한다.
// 화면 규칙(칸 나누기)은 CC가 쓰던 생성기(gen2.py)와 같다 — tests/domain/cc-board.test.mjs가 지킨다.

export const CC_BOARD_HOST = 'work.bokdoong.com';
export const CC_BOARD_PATH = '/cc-board';
export const CC_BOARD_HISTORY_PATH = '/cc-board/history.json';
export const BOARD_ISSUE = 3460;
export const REQUEST_LABEL = '요청';
const REPO = 'workonplus/work';
const API = `https://api.github.com/repos/${REPO}`;
export const HISTORY_SOURCE = 'https://workonplus.github.io/work/cc-board/history.json';
const CACHE_BASE = `https://${CC_BOARD_HOST}/cc-board/__cache/`;
export const FRESH_SECONDS = 300;
const STALE_SECONDS = 86400;
const HISTORY_SECONDS = 3600;
const FETCH_TIMEOUT_MS = 8000;
const KST_MS = 9 * 3600 * 1000;

export const TABS = Object.freeze([
  { id: 'user', name: '사용자 차례', desc: '사용자가 고르거나 확인해야 넘어가는 것' },
  { id: 'todo', name: '시작 전', desc: '받아 두고 순서를 기다리는 것' },
  { id: 'hold', name: '보류', desc: '사용자가 보류·중단으로 정했거나 다른 일을 기다리며 멈춘 것' },
  { id: 'making', name: '만드는 중', desc: '세션이 코드를 쓰고 있고 아직 PR이 없는 것' },
  { id: 'review', name: '검사 중', desc: 'PR이 올라와 시험·검증을 받는 것(merge 직전). 아래쪽은 요청 없이 고친 것' },
  { id: 'done', name: '끝남(오늘)', desc: '오늘 자정(한국 시각)부터 지금까지 반영된 것(자정마다 새로 시작)' },
  { id: 'plan', name: '작업 순서', desc: '남은 일 전체와 순서·완료 예정 — CC가 2시간마다 고침' },
  { id: 'claude', name: 'Claude로 할 일', desc: '앱 서버 AI(API 비용) 대신 Claude 대화로 할 수 있는 일 — 판정·열린 길' },
  { id: 'history', name: '개발 기록', desc: '처음부터 지금까지 반영된 모든 작업 — 언제·무엇·왜·결과. 묶음을 누르면 펼침, 낱말로 찾기' }
]);

// 화면 글자에는 실제 이름을 쓰지 않는다(요청 #4218).
export function publicText(text) {
  return String(text ?? '').replace(/\uba85\uc9c4/g, '사용자');
}

function escapeHtml(text) {
  return publicText(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function codePoints(text, n) {
  return Array.from(String(text ?? '')).slice(0, n).join('');
}

// gen2.py bucket(): 요청 이슈 '### ③ 지금 상태' 줄 → 칸. 'work'는 PR이 있으면 검사 중, 없으면 만드는 중.
export function bucket(line) {
  const w = String(line ?? '').trim().replace(/^\*+|\*+$/g, '').trim();
  const head = w.split('·')[0];
  if (/^(?:보류|펜딩|멈춤)/.test(w)) return 'hold';
  if (head.includes('결정') || w.startsWith('사용자 확인')) return 'user';
  if (/^(?:진행|원인 조사|일부 끝|거의 끝)/.test(w)) return 'work';
  return 'todo';
}

// gen2.py: re.search(r'### ③ 지금 상태\s*\n+(.*)', body) 의 첫 줄.
export function statusLine(body) {
  const match = /### ③ 지금 상태\s*\n+([^\n]*)/.exec(String(body ?? ''));
  return match ? match[1].trim() : '';
}

// gen2.py refs(): PR 제목 + 본문 앞 4000자에서 '요청 #1234'·'#1234'.
export function prRefs(title, body) {
  const text = `${title ?? ''}\n${codePoints(body, 4000)}`;
  const out = new Set();
  for (const match of text.matchAll(/(?:요청\s*#?|#)(\d{3,5})/g)) out.add(Number(match[1]));
  return out;
}

function prText(prs) {
  return [...prs].sort((a, b) => a.number - b.number).map(pr => `PR #${pr.number}${pr.draft ? ' 초안' : ''}`).join(' ');
}

// requests: [{number,title,body,url}], prs: [{number,title,body,draft,url}] → 칸마다 줄(번호 큰 것부터)과 요청 없는 PR.
export function classify(requests, prs) {
  const requestNumbers = new Set(requests.map(item => item.number));
  const byRequest = new Map();
  const loose = [];
  for (const pr of prs) {
    const hits = [...prRefs(pr.title, pr.body)].filter(n => requestNumbers.has(n));
    for (const n of hits) {
      if (!byRequest.has(n)) byRequest.set(n, []);
      byRequest.get(n).push(pr);
    }
    if (!hits.length) loose.push({ number: pr.number, title: String(pr.title ?? '').replace(/^\[[^\]]*\]\s*/, ''), draft: Boolean(pr.draft), url: pr.url });
  }
  const rows = requests.map(item => {
    const line = statusLine(item.body);
    let tab = line ? bucket(line) : 'todo';
    if (tab === 'work') tab = byRequest.has(item.number) ? 'review' : 'making';
    let now = line.replace(/\*\*/g, '');
    if (byRequest.has(item.number)) now = `${prText(byRequest.get(item.number))} · ${now}`;
    return { number: item.number, title: String(item.title ?? '').replace(/^\[요청\]\s*/, ''), tab, now, url: item.url };
  });
  rows.sort((a, b) => b.number - a.number);
  loose.sort((a, b) => b.number - a.number);
  return { rows, loose };
}

// 현황판 이슈 #3460 본문의 손으로 적는 절. <!-- board:이름 --> … <!-- /board:이름 --> 사이만 읽는다.
//  todo  : '- ' 목록 한 줄 = 사용자 할 일 하나
//  claude: 표 한 줄 = | 할 일 | 지금 앱(API) | Claude로 | 상태 | (머리줄·구분줄은 건너뜀)
//  plan  : 표 한 줄 = | 순서 | 할 일 | 언제 | 상태 | (claude와 같은 방식)
//  note  : 맨 위 한 줄 알림(첫 글 줄)
export function boardSection(body, name) {
  const text = String(body ?? '').replace(/\r\n?/g, '\n');
  const open = `<!-- board:${name} -->`;
  const start = text.indexOf(open);
  if (start < 0) return null;
  const end = text.indexOf(`<!-- /board:${name} -->`, start + open.length);
  if (end < 0) return null;
  return text.slice(start + open.length, end);
}

function plain(text) {
  return String(text ?? '').replace(/\*\*|__|`/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
}

function tableRows(body, name, width) {
  const lines = (boardSection(body, name) ?? '').split('\n').map(line => line.trim()).filter(line => line.startsWith('|'));
  const rows = [];
  lines.forEach((line, index) => {
    if (/^\|[\s:|-]+\|?$/.test(line)) return;
    if (index + 1 < lines.length && /^\|[\s:|-]+\|?$/.test(lines[index + 1])) return; // 머리줄
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(plain);
    while (cells.length < width) cells.push('');
    rows.push(cells.slice(0, width));
  });
  return rows;
}

export function boardSections(body) {
  const todoText = boardSection(body, 'todo') ?? '';
  const todo = todoText.split('\n')
    .map(line => /^\s*(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line))
    .filter(Boolean)
    .map(match => plain(match[1]))
    .filter(Boolean);
  const claudeLines = (boardSection(body, 'claude') ?? '').split('\n').map(line => line.trim()).filter(line => line.startsWith('|'));
  const claude = [];
  claudeLines.forEach((line, index) => {
    if (/^\|[\s:|-]+\|?$/.test(line)) return;
    if (index + 1 < claudeLines.length && /^\|[\s:|-]+\|?$/.test(claudeLines[index + 1])) return; // 머리줄
    const cells = line.replace(/^\|/, '').replace(/\|$/, '').split('|').map(plain);
    while (cells.length < 4) cells.push('');
    claude.push(cells.slice(0, 4));
  });
  const note = (boardSection(body, 'note') ?? '').split('\n').map(plain).find(Boolean) ?? '';
  const plan = tableRows(body, 'plan', 4);
  return { todo, claude, plan, note };
}

export function kstDay(ms) {
  return new Date(ms + KST_MS).toISOString().slice(0, 10);
}

function kstTime(ms) {
  return new Date(ms + KST_MS).toISOString().slice(11, 16);
}

// merged: [{number,title,at}] → 오늘(KST) merge된 것만, 늦은 것부터.
export function mergedToday(merged, nowMs) {
  const today = kstDay(nowMs);
  return merged
    .map(pr => ({ ...pr, ms: Date.parse(pr.at) }))
    .filter(pr => Number.isFinite(pr.ms) && kstDay(pr.ms) === today)
    .sort((a, b) => b.ms - a.ms)
    .map(pr => ({ number: pr.number, title: String(pr.title ?? '').replace(/\s*\(#\d+\)\s*$/, ''), time: kstTime(pr.ms) }));
}

const CSS = `:root{--ds-text-title:18px;--ds-text-head:15px;--ds-text-row:13px;--ds-text-meta:12px;--ds-text-button:13px;
--ink:#2a2a23;--muted:#6e6c60;--faint:#8f8c7f;--line:#e4e2da;--bg:#fbfaf7;--head:#f3f1ec;--accent:#3f4f6e;--accent-ink:#fff;--warn:#8a3b2b;--tag:#ebeef3}
@media (prefers-color-scheme:dark){:root{--ink:#e6e3da;--muted:#a9a699;--faint:#8c897d;--line:#3a3934;--bg:#1d1d1a;--head:#26261f;--accent:#a9b8d6;--accent-ink:#1d1d1a;--warn:#e0a08f;--tag:#2c313b}}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0;background:var(--bg);color:var(--ink);font:var(--ds-text-row)/1.5 system-ui,-apple-system,'Noto Sans KR',sans-serif}
main{max-width:1100px;margin:0 auto;padding:12px 16px 24px}
h1{font-size:var(--ds-text-title);margin:0 0 2px;font-weight:600}h2{font-size:var(--ds-text-head);margin:14px 0 6px;font-weight:600;color:var(--accent)}
.sub{color:var(--muted);font-size:var(--ds-text-meta)}.warn{color:var(--warn);font-size:var(--ds-text-meta);margin-top:4px}
ul{margin:0;padding-left:20px}a{color:var(--accent)}
table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600;color:var(--muted);font-size:var(--ds-text-meta);background:var(--head)}td:first-child{white-space:nowrap}td{overflow-wrap:anywhere}
.f{margin:10px 0 4px;display:flex;gap:6px;flex-wrap:wrap}
.f a,.f button{font:inherit;font-size:var(--ds-text-button);padding:2px 10px;border:1px solid var(--line);background:transparent;border-radius:6px;color:var(--accent);text-decoration:none;cursor:pointer;line-height:1.6}
.f .on{background:var(--accent);color:var(--accent-ink);border-color:var(--accent)}
#tabdesc{margin:2px 0 8px}.loose{margin-top:10px}
.tag{display:inline-block;padding:0 6px;border-radius:4px;font-size:var(--ds-text-meta);background:var(--tag);color:var(--accent);white-space:nowrap}
.hm summary{cursor:pointer;padding:6px 0;font-weight:600;color:var(--accent)}.hm summary span{font-weight:400;color:var(--muted);font-size:var(--ds-text-meta)}
.why,.res{font-size:var(--ds-text-meta);color:var(--muted)}.why b,.res b{color:var(--accent);font-weight:600}
#hq{font:inherit;padding:3px 8px;border:1px solid var(--line);border-radius:6px;width:min(360px,100%);margin:4px 0 8px;background:transparent;color:var(--ink)}
@media (max-width:600px){main{padding:10px 16px 20px}.stack,.stack tbody{display:block;width:100%}.stack thead{display:none}.stack tr{display:block;border-bottom:1px solid var(--line);padding:5px 0}.stack td{display:block;border:0;padding:1px 2px}}`;

// 탭 고르기(주소 #), 개발 기록 불러오기·월별/일자별·찾기. 로컬 저장은 쓰지 않는다.
const SCRIPT = `(function(){
var D=JSON.parse(document.getElementById('tabs-data').textContent),ids=D.map(function(t){return t.id});
var links=document.querySelectorAll('.f a[data-k]'),secs=document.querySelectorAll('section[data-tab]');
var HL=null,HM=7,loading=false;
function pick(k){if(ids.indexOf(k)<0)k=document.body.getAttribute('data-first');
links.forEach(function(a){a.classList.toggle('on',a.getAttribute('data-k')===k)});
secs.forEach(function(s){s.hidden=s.getAttribute('data-tab')!==k});
D.forEach(function(t){if(t.id===k)document.getElementById('tabdesc').textContent=t.desc});
if(k==='history')loadH()}
function fromHash(){pick(decodeURIComponent(location.hash.slice(1)))}
window.addEventListener('hashchange',fromHash);fromHash();
function esc(x){return String(x==null?'':x).replace(/\\uba85\\uc9c4/g,'사용자').replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
function drawH(q){var el=document.getElementById('hl');if(!HL)return;q=(q||'').trim().toLowerCase();var by={},order=[];
HL.forEach(function(r){var hay=(r.t+' '+r.why+' '+r.res+' '+r.row+' '+(r.req||[]).join(' ')+' #'+r.n).toLowerCase();if(q&&hay.indexOf(q)<0)return;var m=String(r.d).slice(0,HM);if(!by[m]){by[m]=[];order.push(m)}by[m].push(r)});
var out=[];order.forEach(function(m,i){var rs=by[m],tags={};rs.forEach(function(r){var k=(r.row||r.tag||'').split(/[\\s(·]/)[0].replace(/[①-⑳].*$/,'');if(k)tags[k]=(tags[k]||0)+1});
var top=Object.keys(tags).sort(function(a,b){return tags[b]-tags[a]}).slice(0,6).map(function(k){return k+' '+tags[k]}).join(' · ');
out.push('<details class="hm"'+(i===0||q?' open':'')+'><summary>'+(HM===7?m.replace('-','년 ')+'월':m.slice(5).replace('-','월 ')+'일')+' — '+rs.length+'건 <span>'+esc(top)+'</span></summary><table class="stack"><thead><tr><th>언제</th><th>무엇</th><th>왜 · 결과</th></tr></thead><tbody>');
rs.forEach(function(r){var n=Number(r.n)||0;out.push('<tr><td>'+esc(String(r.d).slice(5))+'</td><td><a href="https://github.com/${REPO}/pull/'+n+'">#'+n+'</a> '+esc(r.t)+(r.req&&r.req.length?' <span class="tag">요청 '+r.req.map(function(x){return '#'+esc(x)}).join(' ')+'</span>':'')+'</td><td>'+(r.why?'<div class="why"><b>왜</b> '+esc(r.why)+'</div>':'')+(r.res?'<div class="res"><b>결과</b> '+esc(r.res)+'</div>':'')+'</td></tr>')});
out.push('</tbody></table></details>')});
el.innerHTML=out.length?out.join(''):'<div class="sub">찾는 기록이 없어요</div>'}
function loadH(){if(HL||loading)return;loading=true;fetch('${CC_BOARD_HISTORY_PATH}').then(function(r){if(!r.ok)throw 0;return r.json()}).then(function(d){HL=d.rows||[];
document.querySelector('.f a[data-k="history"]').textContent='개발 기록 '+HL.length;drawH(document.getElementById('hq').value)}).catch(function(){loading=false;document.getElementById('hl').textContent='개발 기록을 불러오지 못했어요'})}
document.querySelectorAll('#hmode button').forEach(function(b){b.addEventListener('click',function(){HM=+b.getAttribute('data-m');
document.querySelectorAll('#hmode button').forEach(function(x){x.classList.toggle('on',x===b)});drawH(document.getElementById('hq').value)})});
var HT=null;document.getElementById('hq').addEventListener('input',function(e){clearTimeout(HT);var v=e.target.value;HT=setTimeout(function(){drawH(v)},150)});
})();`;

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  let binary = '';
  for (const byte of new Uint8Array(digest)) binary += String.fromCharCode(byte);
  return `'sha256-${btoa(binary)}'`;
}

let policyMemo = null;
export function boardPolicy() {
  policyMemo ??= Promise.all([sha256(SCRIPT), sha256(CSS)]).then(([script, style]) => [
    "default-src 'none'", `script-src ${script}`, `style-src ${style}`, "connect-src 'self'", "img-src 'self' data:",
    "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'"
  ].join('; '));
  return policyMemo;
}

const ROBOTS = 'noindex, nofollow, noarchive';
function pageHeaders(policy, cacheControl = 'no-cache') {
  return {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': policy,
    'X-Robots-Tag': ROBOTS,
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Cache-Control': cacheControl
  };
}

function shell(body, { first = 'review' } = {}) {
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + `<meta name="robots" content="${ROBOTS}"><meta name="referrer" content="no-referrer"><link rel="icon" href="data:,">`
    + `<title>CC 현황판</title><style>${CSS}</style></head><body data-first="${escapeHtml(first)}"><main>${body}</main></body></html>`;
}

function stamp(ms) {
  const iso = new Date(ms + KST_MS).toISOString();
  return `${iso.slice(5, 7)}/${iso.slice(8, 10)} ${iso.slice(11, 16)}`;
}

function rowTable(head, rows) {
  return `<table class="stack"><thead><tr>${head.map(h => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

function safeUrl(url, fallback) {
  return /^https:\/\/github\.com\/workonplus\/work\/(?:issues|pull)\/\d+$/.test(String(url ?? '')) ? url : fallback;
}

// data: fetchBoardData() 결과(캐시된 모양). nowMs: 지금 시각. stale: 새 자료를 못 받아 옛 자료로 그릴 때 true.
export function renderBoard(data, { nowMs = Date.now(), stale = false, historyCount = null } = {}) {
  const { rows, loose } = classify(data.requests, data.prs);
  const done = mergedToday(data.merged, nowMs);
  const manual = { todo: [], claude: [], plan: [], note: '', ...(data.manual ?? {}) };
  const counts = Object.fromEntries(TABS.map(tab => [tab.id, 0]));
  for (const row of rows) counts[row.tab] += 1;
  counts.review += loose.length;
  counts.done = done.length;
  counts.claude = manual.claude.length;
  counts.plan = manual.plan.length;
  const first = ['user', 'todo', 'hold', 'making', 'review', 'done', 'claude'].find(id => counts[id]) ?? 'review';
  const parts = [`<h1>CC 현황판</h1><div class="sub">기준 ${stamp(data.fetchedAt)} · 남은 요청 ${rows.length}건 · 5분마다 새로</div>`];
  if (stale) parts.push(`<div class="warn">새 자료를 불러오지 못했어요 — ${stamp(data.fetchedAt)} 자료예요</div>`);
  if (manual.note) parts.push(`<div class="warn">${escapeHtml(manual.note)}</div>`);
  if (manual.todo.length) parts.push(`<h2>사용자 할 일</h2><ul>${manual.todo.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`);
  parts.push(`<nav class="f" aria-label="칸">${TABS.map(tab => {
    const count = tab.id === 'history' ? (historyCount ?? '') : counts[tab.id];
    return `<a href="#${tab.id}" data-k="${tab.id}">${escapeHtml(`${tab.name} ${count}`.trim())}</a>`;
  }).join('')}</nav><div class="sub" id="tabdesc"></div>`);
  for (const id of ['user', 'todo', 'hold', 'making', 'review']) {
    const mine = rows.filter(row => row.tab === id).map(row => `<tr><td><a href="${escapeHtml(safeUrl(row.url, `https://github.com/${REPO}/issues/${row.number}`))}">#${row.number}</a></td><td>${escapeHtml(row.title)}</td><td>${escapeHtml(row.now)}</td></tr>`);
    let html = `<section data-tab="${id}">${rowTable(['번호', '요청', '지금'], mine)}`;
    if (id === 'review' && loose.length) {
      html += `<div class="sub loose">요청 없는 고침</div>${rowTable(['번호', '무엇', '지금'], loose.map(pr => `<tr><td><a href="${escapeHtml(safeUrl(pr.url, `https://github.com/${REPO}/pull/${pr.number}`))}">PR #${pr.number}</a></td><td>${escapeHtml(pr.title)}</td><td>${pr.draft ? '초안' : '검사·검증 중'}</td></tr>`))}`;
    }
    parts.push(`${html}</section>`);
  }
  parts.push(`<section data-tab="done">${rowTable(['번호', '무엇', '시각'], done.map(pr => `<tr><td><a href="https://github.com/${REPO}/pull/${pr.number}">#${pr.number}</a></td><td>${escapeHtml(pr.title)}</td><td>${pr.time}</td></tr>`))}</section>`);
  parts.push(`<section data-tab="plan">${manual.plan.length
    ? rowTable(['순서', '할 일', '언제', '상태'], manual.plan.map(cells => `<tr>${cells.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`))
    : '<div class="sub">작업 순서를 아직 적지 않았어요</div>'}</section>`);
  parts.push(`<section data-tab="claude">${manual.claude.length
    ? rowTable(['할 일', '지금 앱(API)', 'Claude로', '상태'], manual.claude.map(cells => `<tr>${cells.map(cell => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`))
    : '<div class="sub">아직 적은 것이 없어요</div>'}</section>`);
  parts.push('<section data-tab="history"><div class="f" id="hmode"><button type="button" data-m="7" class="on">월별</button><button type="button" data-m="10">일자별</button></div><input id="hq" type="search" placeholder="찾기(제목·왜·결과·요청 번호)" aria-label="개발 기록 찾기"><div id="hl" class="sub">불러오는 중…</div></section>');
  const tabsData = JSON.stringify(TABS.map(({ id, desc }) => ({ id, desc }))).replace(/</g, '\\u003c');
  parts.push(`<script type="application/json" id="tabs-data">${tabsData}</script><script>${SCRIPT}</script>`);
  return shell(parts.join(''), { first });
}

export function renderFailure() {
  return shell('<h1>CC 현황판</h1><div class="warn">불러오지 못했어요</div>');
}

async function github(path, env) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'bokdoong-cc-board', 'X-GitHub-Api-Version': '2022-11-28' };
  if (env?.GITHUB_READ_TOKEN) headers.Authorization = `Bearer ${env.GITHUB_READ_TOKEN}`;
  const response = await fetch(`${API}/${path}`, { headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`GitHub ${response.status}`);
  return response.json();
}

async function pages(path, env, maxPages = 3) {
  const out = [];
  for (let page = 1; page <= maxPages; page += 1) {
    const list = await github(`${path}&per_page=100&page=${page}`, env);
    if (!Array.isArray(list)) throw new Error('GitHub list');
    out.push(...list);
    if (list.length < 100) break;
  }
  return out;
}

// GitHub 공개 REST에서 현황판 자료를 모아 작은 모양으로 줄인다(본문은 칸 나누기에 필요한 앞부분만).
export async function fetchBoardData(env, nowMs = Date.now()) {
  const since = new Date(nowMs - 2 * 86400 * 1000).toISOString();
  const [open, closed, boardIssue] = await Promise.all([
    pages('issues?state=open', env),
    pages(`issues?state=closed&sort=updated&direction=desc&since=${encodeURIComponent(since)}`, env),
    github(`issues/${BOARD_ISSUE}`, env)
  ]);
  const requests = [];
  const prs = [];
  for (const item of open) {
    if (item.pull_request) {
      prs.push({ number: item.number, title: item.title, body: codePoints(item.body, 4000), draft: Boolean(item.draft), url: item.html_url });
    } else if ((item.labels ?? []).some(label => (typeof label === 'string' ? label : label?.name) === REQUEST_LABEL)) {
      const line = statusLine(item.body);
      requests.push({ number: item.number, title: item.title, body: line ? `### ③ 지금 상태\n${line}` : '', url: item.html_url });
    }
  }
  const merged = closed
    .filter(item => item.pull_request?.merged_at)
    .map(item => ({ number: item.number, title: item.title, at: item.pull_request.merged_at }));
  return { fetchedAt: nowMs, requests, prs, merged, manual: boardSections(boardIssue?.body) };
}

function cacheKey(name) {
  return new Request(`${CACHE_BASE}${name}`);
}

async function cacheGet(cache, name) {
  if (!cache) return null;
  const hit = await cache.match(cacheKey(name));
  return hit ? hit.json() : null;
}

function cachePut(cache, name, data, seconds, context) {
  if (!cache) return;
  const stored = cache.put(cacheKey(name), new Response(JSON.stringify(data), {
    headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${seconds}` }
  }));
  if (context?.waitUntil) context.waitUntil(stored);
}

// 개발 기록: Pages 배포물 cc-board/history.json({"count":N,"rows":[…]})을 1시간 캐시해 그대로 내준다(본문은 풀지 않음).
async function historyText(cache, context) {
  const key = cacheKey('history');
  const hit = cache ? await cache.match(key) : null;
  if (hit) return hit.text();
  const response = await fetch(HISTORY_SOURCE, { headers: { 'User-Agent': 'bokdoong-cc-board' }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`history ${response.status}`);
  const text = await response.text();
  if (!/^\{"count":\d+,"rows":\[/.test(text)) throw new Error('history shape');
  if (cache) {
    const stored = cache.put(key, new Response(text, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${HISTORY_SECONDS}` } }));
    if (context?.waitUntil) context.waitUntil(stored);
  }
  return text;
}

export function historyCountOf(text) {
  const match = /^\{"count":(\d+),/.exec(String(text ?? '').slice(0, 40));
  return match ? Number(match[1]) : null;
}

export function ccBoardRoute(host, path) {
  if (host !== CC_BOARD_HOST) return null;
  if (path === CC_BOARD_PATH || path === `${CC_BOARD_PATH}/`) return 'page';
  if (path === CC_BOARD_HISTORY_PATH) return 'history';
  return null;
}

export async function ccBoardResponse(request, route, env, context, { nowMs = Date.now() } = {}) {
  const head = request.method === 'HEAD';
  const cache = globalThis.caches?.default;
  const policy = await boardPolicy();
  if (route === 'history') {
    try {
      const text = await historyText(cache, context);
      return new Response(head ? null : text, { headers: {
        'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': ROBOTS, 'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer', 'Cache-Control': 'public, max-age=300' } });
    } catch {
      return new Response(head ? null : '{"error":"불러오지 못했어요"}', { status: 503, headers: {
        'Content-Type': 'application/json; charset=utf-8', 'X-Robots-Tag': ROBOTS, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } });
    }
  }
  if (new URL(request.url).pathname.endsWith('/')) {
    return new Response(null, { status: 301, headers: { Location: `https://${CC_BOARD_HOST}${CC_BOARD_PATH}`, 'X-Robots-Tag': ROBOTS } });
  }
  let data = await cacheGet(cache, 'fresh');
  let stale = false;
  if (!data) {
    try {
      data = await fetchBoardData(env, nowMs);
      cachePut(cache, 'fresh', data, FRESH_SECONDS, context);
      cachePut(cache, 'stale', data, STALE_SECONDS, context);
    } catch {
      data = await cacheGet(cache, 'stale');
      stale = Boolean(data);
    }
  }
  if (!data) {
    return new Response(head ? null : renderFailure(), { status: 503, headers: pageHeaders(policy, 'no-store') });
  }
  let historyCount = null;
  try {
    const hit = cache ? await cache.match(cacheKey('history')) : null;
    if (hit) historyCount = historyCountOf(await hit.text());
  } catch { /* 개수는 개발 기록을 열면 채운다 */ }
  return new Response(head ? null : renderBoard(data, { nowMs, stale, historyCount }), { headers: pageHeaders(policy) });
}

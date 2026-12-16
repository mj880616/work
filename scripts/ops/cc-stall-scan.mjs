#!/usr/bin/env node
// CC 점검용: 멈춘 일 찾기 (docs/command-center-ops.md 4-2절, 2026-12-12 사용자 결정)
// 1) 열린 PR 중 N시간(기본 2) 넘게 안 움직인 것
// 2) 열린 '요청' 이슈 중 상태 줄(### ③ 지금 상태)이 없거나, 상태가 '시작 전·대기'인데 그 요청을 가리키는 열린 PR이 있는 것
// 3) 열린 '요청' 이슈 중 상태 줄이 N시간 넘게 그대로인데 연결된 열린 PR도 없는 것(손 놓은 요청)
// gh CLI(REST)만 쓴다. 출력은 사람이 읽는 줄. 하나라도 나오면 종료 코드 1.
import { execFileSync } from 'node:child_process';

const REPO = process.env.CC_REPO || 'workonplus/work';
const HOURS = Number(process.argv[2] || 2);
const now = Date.now();
const old = (t) => (now - Date.parse(t)) / 3.6e6 > HOURS;

function api(path) {
  const out = execFileSync('gh', ['api', '--paginate', path], { encoding: 'utf8', maxBuffer: 64 << 20 });
  return JSON.parse('[' + out.replace(/\]\s*\[/g, ',').replace(/^\[|\]$/g, '') + ']');
}

const prs = api(`repos/${REPO}/pulls?state=open&per_page=100`);
const issues = api(`repos/${REPO}/issues?state=open&labels=%EC%9A%94%EC%B2%AD&per_page=100`).filter((i) => !i.pull_request);

const reqNums = new Set(issues.map((i) => i.number));
const prsByReq = new Map();
for (const p of prs) {
  const txt = `${p.title}\n${(p.body || '').slice(0, 4000)}`;
  for (const m of txt.matchAll(/(?:#|요청\s*)(\d{3,5})/g)) {
    const n = Number(m[1]);
    if (reqNums.has(n)) prsByReq.set(n, [...(prsByReq.get(n) || []), p.number]);
  }
}

const lines = [];
for (const p of prs) {
  if (old(p.updated_at)) {
    const h = Math.round((now - Date.parse(p.updated_at)) / 3.6e6);
    lines.push(`멈춘 PR #${p.number}${p.draft ? '(초안)' : ''} ${h}시간 · ${p.title.slice(0, 50)}`);
  }
}
for (const i of issues) {
  const m = (i.body || '').match(/### ③ 지금 상태\s*\n+(.*)/);
  const st = m ? m[1].trim() : '';
  const linked = prsByReq.get(i.number) || [];
  if (!st) lines.push(`상태 줄 없음 요청 #${i.number} · ${i.title.slice(0, 50)}`);
  else if (/^(\*\*)?(시작 전|대기)/.test(st) && linked.length) lines.push(`상태 낡음 요청 #${i.number} (열린 PR ${linked.map((n) => '#' + n).join(' ')}) · ${st.slice(0, 40)}`);
  else if (!linked.length && !/^(\*\*)?(보류|펜딩|멈춤)/.test(st) && old(i.updated_at)) lines.push(`손 놓은 요청 #${i.number} · ${st.slice(0, 50)}`);
}

console.log(lines.length ? lines.join('\n') : '멈춘 일 없음');
process.exit(lines.length ? 1 : 0);

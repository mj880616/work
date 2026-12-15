// CC-현황판주소(요청 #4218): CC 현황판 '개발 기록' 탭 자료(history.json)를 만든다.
// merge된 PR마다 언제·무엇·왜·결과 한 줄. 규칙은 CC가 쓰던 hist.py와 같다(tests/cc-board-history.test.mjs).
// 쓰는 법: GH_TOKEN=<workflow 토큰> node scripts/cc-board-history.mjs <출력 파일> [앞 판 주소]
// 출력: {"count":N,"rows":[{n,d,t,tag,row,why,res,req}]} — count가 맨 앞(Worker가 본문을 풀지 않고 개수를 읽음).
// pages-deploy.yml이 main 배포 때마다 돌려 Pages 배포물 cc-board/history.json에 둔다(저장소에 쓰지 않음, 실패하면 파일 없이 배포).
// 앞 판(지금 배포된 파일)이 있으면 최근에 바뀐 PR만 읽어 더하고(GitHub 요청 몇 개), 없으면 처음부터 모두 읽는다. 공개 자료(PR 제목·본문)만 읽는다.
import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const KST_MS = 9 * 3600 * 1000;
const END = '(?![\\s\\S])'; // Python \Z

function cut(text, n) {
  const chars = Array.from(String(text ?? ''));
  return chars.length > n ? `${chars.slice(0, n).join('')}…` : chars.join('');
}

function stripEnds(text, chars) {
  const set = new Set(chars);
  const arr = Array.from(text);
  let a = 0;
  let b = arr.length;
  while (a < b && set.has(arr[a])) a += 1;
  while (b > a && set.has(arr[b - 1])) b -= 1;
  return arr.slice(a, b).join('');
}

export function clean(s, n = 160) {
  let t = String(s ?? '').replace(/<!--[\s\S]*?-->/g, '');
  t = t.replace(/`([^`]*)`/g, '$1').replace(/\*\*|__/g, '');
  t = t.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/https?:\/\/\S+/g, '');
  t = stripEnds(t.replace(/\s+/g, ' '), ' -·:');
  return cut(t, n);
}

export function field(b, ...labels) {
  for (const lab of labels) {
    const m = new RegExp(`^[\\s>*-]*${lab}\\s*[:：]\\s*(.+)$`, 'm').exec(b);
    if (m && clean(m[1])) return clean(m[1]);
  }
  return '';
}

function firstLine(block) {
  for (const line of block.split('\n')) {
    const t = clean(line);
    if (t && !t.startsWith('|') && !t.startsWith('---') && Array.from(t).length > 4) return t;
  }
  return '';
}

export function sectionFirst(b, ...heads) {
  for (const h of heads) {
    const m = new RegExp(`^#{1,4}\\s*(?:\\d+\\.\\s*)?${h}[^\\n]*\\n+(.*?)(?=\\n#{1,4}\\s|${END})`, 'ms').exec(b);
    if (m) {
      const t = firstLine(m[1]);
      if (t) return t;
    }
  }
  return '';
}

export function numbered(b, num, word) {
  const m = new RegExp(`^\\s*${num}\\.\\s*${word}[^\\n]*\\n(.*?)(?=^\\s*\\d+\\.\\s|${END})`, 'ms').exec(b);
  if (!m) {
    const m2 = new RegExp(`^\\s*${num}\\.\\s*${word}\\s*[:：(（][^\\n]*?[)）]?\\s*[:：]?\\s*(.+)$`, 'm').exec(b);
    return m2 ? clean(m2[1]) : '';
  }
  return firstLine(m[1]);
}

const BAD = ['해당 없음', '줄 세우기', '겹침', '없음', '먼저 알 것', '(비움', '비움', '사실', '추정'];
function ok(x) {
  return Boolean(x) && !BAD.some(prefix => x.startsWith(prefix)) && Array.from(x).length > 6;
}

export function requestTitle(title) {
  return String(title ?? '').replace(/^\[요청\](\[[^\]]*\])*\s*/, '').trim();
}

function kstStamp(iso) {
  return new Date(Date.parse(iso) + KST_MS).toISOString().slice(0, 16).replace('T', ' ');
}

// pr: {n, t, at, b}(b = 본문 앞 6000자), requestTitles: Map<string 번호, 요청 제목>
export function historyRow(pr, requestTitles = new Map()) {
  const b = Array.from(String(pr.b ?? '').replace(/\r\n?/g, '\n')).slice(0, 6000).join('');
  const title = String(pr.t ?? '').replace(/\s+/g, ' ').trim();
  const head = `${title}\n${Array.from(b).slice(0, 3000).join('')}`;
  const reqs = [...new Set([...head.matchAll(/요청\s*#?(\d{3,5})/g)].map(m => m[1]))].sort();
  const tagMatch = /^\[([^\]]+)\]/.exec(title);
  const tag = tagMatch ? tagMatch[1] : '';
  const row = field(b, '행 이름', '행');
  let why = field(b, '배경', '왜', '목적') || numbered(b, '3', '원인') || sectionFirst(b, '원인', '배경', '왜', 'Why', 'Summary', '무엇', '요약');
  let res = field(b, '한 줄 요약', '요약') || sectionFirst(b, '결과', '변경', '무엇이 바뀌', '바뀐 것', 'Changes', 'Summary') || numbered(b, '4', '변경');
  if (!ok(why)) why = '';
  const rq = reqs.filter(r => requestTitles.has(r)).map(r => requestTitles.get(r));
  if (rq.length) why = `요청: ${clean(rq[0], 120)}${why && !rq[0].includes(why) ? ` — ${why}` : ''}`;
  if (!ok(res)) res = clean(title.replace(/^\[[^\]]*\]\s*/, ''), 160);
  return { n: pr.n, d: kstStamp(pr.at), t: title, tag, row: Array.from(row).slice(0, 60).join(''), why, res, req: reqs.slice(0, 3) };
}

export function buildHistory(prs, requestTitles) {
  const rows = prs.map(pr => historyRow(pr, requestTitles));
  rows.sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0));
  return `{"count":${rows.length},"rows":${JSON.stringify(rows)}}`;
}

async function github(path) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'bokdoong-cc-board-history', 'X-GitHub-Api-Version': '2022-11-28' };
  if (process.env.GH_TOKEN) headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  const response = await fetch(`https://api.github.com/repos/workonplus/work/${path}`, { headers, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`GitHub ${response.status} ${path}`);
  return response.json();
}

function prShape(pr) {
  return { n: pr.number, t: pr.title, at: pr.merged_at, b: pr.body ?? '' };
}

// 앞 판(배포된 history.json)의 rows와 새로 고친 rows를 번호로 합친다(새것이 이김).
export function mergeRows(previousRows, freshRows) {
  const byNumber = new Map(previousRows.map(row => [row.n, row]));
  for (const row of freshRows) byNumber.set(row.n, row);
  return [...byNumber.values()];
}

export function historyText(rows) {
  const sorted = [...rows].sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : 0) || b.n - a.n);
  return `{"count":${sorted.length},"rows":${JSON.stringify(sorted)}}`;
}

async function requestTitlesFor(numbers) {
  const titles = new Map();
  for (let page = 1; page <= 50; page += 1) {
    const list = await github(`issues?state=all&labels=${encodeURIComponent('요청')}&sort=created&direction=desc&per_page=100&page=${page}`);
    for (const item of list) titles.set(String(item.number), requestTitle(item.title));
    if (list.length < 100 || (numbers && [...numbers].every(n => titles.has(n) || Number(n) > Math.min(...list.map(i => i.number))))) break;
  }
  return titles;
}

async function previousHistory(url) {
  if (!url) return null;
  try {
    const response = await fetch(url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) return null;
    const data = await response.json();
    return Array.isArray(data?.rows) && data.rows.length ? data.rows : null;
  } catch {
    return null;
  }
}

function kstMs(d) {
  return Date.parse(`${String(d).replace(' ', 'T')}:00+09:00`);
}

// 앞 판이 있으면 최근에 바뀐 닫힌 PR(앞 판 마지막 merge 이틀 전까지)만 읽어 더한다. 없으면 처음부터 모두 읽는다.
async function main(out, previousUrl) {
  if (!out) throw new Error('출력 파일을 주세요');
  const previous = await previousHistory(previousUrl);
  const prs = [];
  if (previous) {
    const cutoff = Math.max(...previous.map(row => kstMs(row.d)).filter(Number.isFinite)) - 2 * 86400 * 1000;
    for (let page = 1; page <= 10; page += 1) {
      const list = await github(`pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`);
      for (const pr of list) if (pr.merged_at) prs.push(prShape(pr));
      if (list.length < 100 || Date.parse(list.at(-1).updated_at) < cutoff) break;
    }
  } else {
    for (let page = 1; page <= 100; page += 1) {
      const list = await github(`pulls?state=closed&per_page=100&page=${page}`);
      for (const pr of list) if (pr.merged_at) prs.push(prShape(pr));
      if (list.length < 100) break;
    }
  }
  const wanted = new Set(prs.flatMap(pr => [...`${pr.t}\n${pr.b.slice(0, 3000)}`.matchAll(/요청\s*#?(\d{3,5})/g)].map(m => m[1])));
  const titles = await requestTitlesFor(previous ? wanted : null);
  const fresh = prs.map(pr => historyRow(pr, titles));
  const rows = previous ? mergeRows(previous, fresh) : fresh;
  await writeFile(out, historyText(rows));
  console.log(`${previous ? '더함' : '처음부터'}: 읽은 PR ${prs.length}, 기록 ${rows.length}`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv[2], process.argv[3]).catch(error => { console.error(error.message); process.exit(1); });
}

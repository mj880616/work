// WEEKLY-수기수정본(요청 3661): 한글 프로그램에서 고쳐 올린 '내 수정본'의 4. 1) 산하조직·3. 2) 투쟁 사업장 표에 사람이 새로 쓰거나 고친 줄을
// 그 조직의 조직 기록으로 채우는 순수 규칙 한 곳(화면·네트워크 없음). 읽기·쓰기는 weekly-final-fill.js.
// 왜: 두 표의 칸은 다음 주부터 조직 기록 '창'에서 다시 만든다(journal-hwpx.js applyWindow). 수정본에만 있는 줄은 조직 기록에 없으면 다음 주 보고에서 사라진다.
// 규칙(#3518 주간 보고 → 조직 기록 채우기와 같은 결정: 같은 글이면 건너뜀, 표시 없음, 지난 줄 일괄 없음):
//   - 새 줄 = 그 주에 Web2가 내준 초안 줄(draft.issued, weekly-lines.mjs — 원장 자동 기록과 같은 기준)에 없는 줄. 기준이 없으면 채우지 않는다.
//   - 수정본이 초안과 너무 다르면(다른 주 파일 등) 채우지 않는다(원장 자동 기록과 같은 60% 기준).
//   - 조직 = 그 표 줄의 조직 칸 이름이 내 담당조직 하나와 맞을 때만(org-name-match.mjs matchOrg). 안 맞으면 세기만 한다.
//   - 같은 조직·그 주에 같은 글 기록이 이미 있으면 건너뜀(record-window-model.mjs filledAlready — #3518 과 같은 함수).
//   - 줄머리 '- '와 Web2가 붙인 날짜('11.2.' · '11.2.~11.5.')는 떼어 기록 날짜로 쓴다. 날짜가 없으면 그 주 금요일의 '날짜 없음' 기록.
// 글은 업무 글이다 — 로그·오류 보고에 넣지 않는다.
import {squashLine, readIssued, WEEKLY_LINE_CHARS} from './weekly-lines.mjs';
import {matchOrg} from './org-name-match.mjs';
import {filledAlready, fillKey, RECORD_MAX} from './record-window-model.mjs';

export const FILL_CHANGED_MAX = 0.6;   // 수정본 줄 가운데 초안에 없는 줄이 이 비율을 넘으면 채우지 않음(ai-assist ledger-weekly.ts WEEKLY_CHANGED_MAX 와 같음)
export const FILL_MIN_LINES = 3;       // 수정본에서 읽은 줄이 이보다 적으면 비교를 믿지 않음(WEEKLY_MIN_LINES 와 같음)
export const FILL_MAX = 40;            // 한 번에 채우는 기록 상한(넘으면 앞 40줄만, 나머지는 세기만)
// 표 → 비교할 절(weekly-lines.mjs 절 이름): 3. 2) 투쟁 사업장은 'struggle', 4. 1) 산하조직은 'orgs'.
const TABLES = Object.freeze([['sites', 'struggle'], ['orgs', 'orgs']]);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;
const okDay = d => typeof d === 'string' && DAY.test(d) && new Date(Date.parse(`${d}T00:00:00Z`)).toISOString().slice(0, 10) === d;
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const LEAD = /^\s*[-–—·•○◦ㆍ∙※]\s*/u;
const MD = /^(\d{1,2})\.\s?(\d{1,2})\.?/;
const RANGE = /^\s*[~∼〜～]\s*/u;

// 월·일 → 주 월요일에서 가장 가까운 해의 날짜(보고는 연말·연초를 넘나든다).
function nearDay(week, m, d) {
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31)) return null;
  const y = Number(week.slice(0, 4)), base = Date.parse(`${week}T00:00:00Z`);
  let best = null;
  for (const year of [y - 1, y, y + 1]) {
    const day = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (!okDay(day)) continue;
    const gap = Math.abs(Date.parse(`${day}T00:00:00Z`) - base);
    if (!best || gap < best.gap) best = {day, gap};
  }
  return best && best.gap <= 183 * DAY_MS ? best.day : null;
}

// 표 한 줄 글 → {text, day, end_day, none}. 날짜를 읽지 못하면 그 주 금요일의 날짜 없음 기록. 글이 비면 null.
export function fillLine(raw, week) {
  let s = String(raw ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]+/g, ' ').trim();
  s = s.replace(LEAD, '');
  let day = null, end = null;
  const a = MD.exec(s);
  if (a && okDay(week)) {
    const first = nearDay(week, Number(a[1]), Number(a[2]));
    if (first) {
      let rest = s.slice(a[0].length);
      const r = RANGE.exec(rest), b = r ? MD.exec(rest.slice(r[0].length)) : null;
      if (b) { const last = nearDay(week, Number(b[1]), Number(b[2])); if (last && last > first) { end = last; rest = rest.slice(r[0].length + b[0].length); } }
      // 날짜 뒤가 띄어쓰기로 이어질 때만 날짜로 본다('3.1운동'처럼 붙은 글은 글 그대로).
      if (!rest || /^\s/.test(rest)) { day = first; s = rest.trim(); } else end = null;
    }
  }
  if (!s || !fillKey(s)) return null;
  if ([...s].length > RECORD_MAX) s = [...s].slice(0, RECORD_MAX).join('');
  return day ? {text: s, day, end_day: end, none: false} : {text: s, day: okDay(week) ? addDays(week, 4) : null, end_day: null, none: true};
}

// 조직 칸 이름(여러 줄일 수 있음: 이름 + 쟁의 단계 등) → 내 담당조직 하나 또는 null.
function orgOfCell(names, orgs) {
  const list = (Array.isArray(names) ? names : [names]).map(n => String(n ?? '').trim()).filter(Boolean);
  for (const n of [list.join(' '), ...list]) { const hit = matchOrg(n, orgs); if (hit) return hit; }
  return null;
}

// 채울 계획.
//   report  = 수정본을 엔진으로 읽은 보고 자료(weekly-hwpx/report.mjs readReport 모양 — {orgs:[{org, status}], sites:[같은 모양]})
//   lines   = 수정본 1~4절 글 줄(weekly-lines.mjs issuedFromSections(...).lines — 비율 기준)
//   issued  = 그 주 draft.issued(Web2가 내준 초안 줄)
//   orgs    = 내 담당조직 [{id, name, aliases}], records = 그 주 창 범위의 조직 기록(record-window-model.mjs recordItem 모양)
// 반환 {status:'ok'|'no_baseline'|'few_lines'|'too_different', plans:[{organization_id, raw_text, day, end_day, day_none, table}],
//       counts:{fresh, same, no_org, over}}. status 가 ok 가 아니면 plans 는 비어 있다.
export function finalFillPlan({report, lines = [], issued, orgs = [], records = [], week = ''} = {}) {
  const counts = {fresh: 0, same: 0, no_org: 0, over: 0};
  const empty = status => ({status, plans: [], counts});
  const base = readIssued(issued);
  if (!base || !okDay(week)) return empty('no_baseline');
  const known = new Map(), all = new Set();
  for (const l of base.lines) { const k = squashLine(l.text); if (!k) continue; all.add(k); if (!known.has(l.section)) known.set(l.section, new Set()); known.get(l.section).add(k); }
  const mine = (Array.isArray(lines) ? lines : []).map(l => squashLine(l?.text)).filter(k => [...k].length >= 2);
  if (mine.length < FILL_MIN_LINES) return empty('few_lines');
  if (mine.filter(k => !all.has(k)).length / mine.length > FILL_CHANGED_MAX) return empty('too_different');
  const plans = [], seen = new Set(), list = (Array.isArray(orgs) ? orgs : []).filter(o => o && o.id);
  for (const [table, section] of TABLES) {
    const had = known.get(section) ?? new Set();
    for (const row of report?.[table] ?? []) {
      const org = orgOfCell(row?.org, list);
      for (const raw of row?.status ?? []) {
        const text = typeof raw === 'string' ? raw : raw?.text;
        const key = squashLine(String(text ?? '').replace(/[\r\n]+/g, ' ').slice(0, WEEKLY_LINE_CHARS * 2));
        if ([...key].length < 2 || had.has(key)) continue;
        counts.fresh++;
        if (!org) { counts.no_org++; continue; }
        const line = fillLine(text, week);
        if (!line) continue;
        const id = String(org.id), once = `${id}\u0000${fillKey(line.text)}`;
        if (seen.has(once) || filledAlready({org: id, day: line.day, text: line.text, records})) { counts.same++; seen.add(once); continue; }
        seen.add(once);
        if (plans.length >= FILL_MAX) { counts.over++; continue; }
        plans.push({organization_id: id, raw_text: line.text, day: line.day, end_day: line.end_day, day_none: line.none, table});
      }
    }
  }
  return {status: 'ok', plans, counts};
}

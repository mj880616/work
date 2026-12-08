// WEEKLY-한글초안 시제품: 주간보고 .hwpx ↔ 보고 자료(JSON) 변환.
//
// 보고 자료 모양(공개 저장소라 예시는 자리표시만):
// {
//   title: '○○팀 주간보고', date: '2026년 1월 5일(월)',
//   requests: [{day: '1.7.(수)', items: [{what: '10:00 / 행사 A / 장소 A', who: ['참석자 A']}]}],
//   schedule: ['- 일정 A'],                       // 1. 요청사항 › 2) 주요 일정 아래 바탕글 줄
//   discuss: ['- 안건 A — 설명 A (조직 A)'],       // 요청 절 논의 요청 자리(discuss) 제목 아래 바탕글 줄(S46-27, 2)과 같은 모양, 없으면 빈 줄)
//            줄 대신 {embed: 붙인 문서 .hwpx 묶음, name} 이 오면 그 문서 본문을 그 자리에 그대로 넣는다(S67-29, embed.mjs).
//   summary: [{area: ['사업영역 A'], rows: [      // 2. 기본·영역·의제 사업 › 1) 요약 표
//     {task: ['세부 과제 A-1'], progress: ['- 진행 A', {text: '- 바뀐 줄', changed: true}], owner: ['담당 A']},
//     {task: null, progress: [...], owner: null}, // null = 위 칸과 합친 칸(세로 병합)
//   ]}],
//   (안내·확인 표시 줄은 한글 파일에 넣지 않는다 — 화면에만, WEEKLY-출력정리 2026-10-23 12:43)
//   details: [{heading: '(1) 회의 A', box: [{label: '제목', lines: ['회의 A']}, {label: '내용', lines: ['- 내용 A']}]}],
//   rallies: [{when: [], name: [], attend: []}],  // 3. 투쟁 사업 › 1) 집회·농성 등
//   sites: [{org: ['조직 A'], status: ['- 현황 A']}],  // 3. › 2) 투쟁 사업장 현황
//   orgs: [{org: ['조직 A'], status: ['- 소식 A']}],   // 4. 산하조직 현황 › 1) 요약
//   orgNotes: ['- 참고 A'],                      // 4. › 2) 참고자료 아래 바탕글 줄
//   calendar: [{day: '1.7.(수)', items: [{what: '10:00 / 일정 A / 장소 A', who: ['참석자 A']}]}],  // 5. 주요 일정(요청 표와 같은 모양)
//   calendarNotes: ['※ 1.8.(목) 담당 A 휴가'],
// }
// 줄은 글자 또는 {text, changed}. changed 줄은 양식 안의 "바뀐 글" 글자 모양(같은 크기·글꼴의 파란 글씨)으로 쓴다.
// progress·status 옆의 paras(선택)는 줄마다 확정본 문단 모양 번호(왼쪽 여백·들여쓰기, WEEKLY-한글파일다듬기 ⑥). 없으면 칸 견본 모양.
import {el, clone, kid, kids, walk, textOf} from './xml.mjs';
import {readXml, setXml, clonePkg, headerStyles} from './hwpx.mjs';
import {readPrototypes, renumber, isBoxTable} from './template.mjs';
// 양식 글자(항목 제목·표 머리 칸·상자 칸 이름)는 '내 양식'에서 만든 profile 이 준다(form-profile.mjs, WEEKLY-내양식자유변형 ⑤-1).
import {needProfile} from './form-profile.mjs';
import {headerMetrics, layoutTable} from './layout.mjs';
import {isWeekendLabel} from './schedule.mjs';
// S67-29: 논의 요청 자리(discuss) 줄에 붙인 한글 문서를 그 안건 아래에 그대로(embed.mjs).
import {embedDoc, bodyWidthOf} from './embed.mjs';
// 한글 파일 글자 색 기준 한 곳(앱 화면 색 토큰과 같은 값 — colors.mjs).
import {DETAIL_HEADING_COLOR, CELL_TEXT_COLOR} from './colors.mjs';
import {lineRuns} from '../cell-format.mjs';

export const CHANGED_COLOR = '#0000FF';
export const lineText = line => (typeof line === 'string' ? line : line.text);
export const isChanged = line => typeof line === 'object' && line !== null && !!line.changed;

// ── 읽기 ─────────────────────────────────────────────────────────────
const cellLines = tc => kids(kid(tc, 'hp:subList'), 'hp:p').map(p => textOf(p).replace(/\s+$/, ''));
// WEEKLY-한글파일다듬기 ⑥(#1034 남은 위험): 칸 줄마다의 문단 모양 번호(paraPrIDRef — 왼쪽 여백·들여쓰기). 확정본에서 줄마다 들여쓰기가 달랐는데
// 생성기가 칸 견본 문단 하나(첫 줄 모양)로 모든 줄을 써서 들여쓰기가 사라졌다. 이제 바탕 줄에 이 번호를 같이 들고 다닌다(paras, 줄과 같은 순서).
const cellParas = tc => kids(kid(tc, 'hp:subList'), 'hp:p').map(p => p.attrs.paraPrIDRef ?? null);
const trimLines = lines => { const out = [...lines]; while (out.length && !out[out.length - 1].trim()) out.pop(); while (out.length && !out[0].trim()) out.shift(); return out; };
// 줄과 문단 모양을 같이 다듬는다(앞뒤 빈 줄 빼기) → {lines, paras}
const trimPair = (lines = [], paras = []) => {
  let a = 0, b = lines.length;
  while (b > a && !String(lines[b - 1]).trim()) b--;
  while (a < b && !String(lines[a]).trim()) a++;
  return {lines: lines.slice(a, b), paras: paras.slice(a, b)};
};
const addr = tc => ({row: Number(kid(tc, 'hp:cellAddr').attrs.rowAddr), col: Number(kid(tc, 'hp:cellAddr').attrs.colAddr), rs: Number(kid(tc, 'hp:cellSpan').attrs.rowSpan), cs: Number(kid(tc, 'hp:cellSpan').attrs.colSpan)});

// 표를 논리 열(머리 칸 = 열)로 읽는다. → {head:[글], rows:[[{lines, start, rs}|null]]} (null = 위 칸에 합쳐진 자리)
export function readTable(tbl) {
  const trs = kids(tbl, 'hp:tr');
  const headCells = kids(trs[0], 'hp:tc').map(tc => ({...addr(tc), lines: cellLines(tc)}));
  const logical = col => headCells.findIndex(h => col >= h.col && col < h.col + h.cs);
  const rows = trs.slice(1).map(() => Array(headCells.length).fill(null));
  for (const tr of trs.slice(1)) {
    for (const tc of kids(tr, 'hp:tc')) {
      const a = addr(tc);
      const i = logical(a.col);
      if (i < 0 || a.row < 1) continue;
      const slot = rows[a.row - 1];
      if (slot[i]) { slot[i].lines.push(...cellLines(tc)); slot[i].paras.push(...cellParas(tc)); } // 숨은 좁은 열 등으로 한 논리 열에 칸이 둘이면 이어 붙인다
      else slot[i] = {lines: cellLines(tc), paras: cellParas(tc), rs: a.rs, start: true, border: tc.attrs.borderFillIDRef};
    }
  }
  return {head: headCells.map(h => h.lines.join('').trim()), rows};
}

// 읽은 표 열쇠 → profile.heads 열쇠
const TABLE_KEYS = Object.freeze({request: 'requestTable', summary: 'summaryTable', rally: 'rallyTable', site: 'siteTable', org: 'orgTable', schedule: 'scheduleTable'});
export function findTables(pkg, {profile} = {}) {
  needProfile(profile);
  const sec = readXml(pkg, 'Contents/section0.xml');
  const found = {boxes: []};
  for (const p of kids(sec.root, 'hp:p')) {
    for (const n of walk(p)) {
      if (n.name !== 'hp:tbl') continue;
      if (isBoxTable(n, profile)) { found.boxes.push({anchor: p, tbl: n}); continue; }
      const t = readTable(n);
      for (const [key, head] of Object.entries(TABLE_KEYS).map(([k, h]) => [k, profile.heads[h]])) if (!found[key] && head.every((h, i) => t.head[i] === h) && t.head.length === head.length) found[key] = t;
    }
  }
  found.top = kids(sec.root, 'hp:p');
  return found;
}

// 2열 표(조직명 | 현황 등) → [{org, status, borders, src}]. borders = 칸마다 확정본의 테두리 번호(양식의 줄별 굵은 구분선·
// 바깥 테두리를 그대로 따르기 위해), src = 확정본 표에서 몇 번째 줄인지(머리 줄 뺌).
export function pairsFromTable(t) {
  return t.rows.map(([a, b], src) => { const st = trimPair(b?.lines, b?.paras); return {org: trimLines(a?.lines ?? []), status: st.lines, paras: st.paras, borders: [a?.border ?? null, b?.border ?? null], src}; })
    .filter(r => r.org.length || r.status.length);
}
export function ralliesFromTable(t) {
  return t.rows.map(([a, b, c]) => ({when: trimLines(a?.lines ?? []), name: trimLines(b?.lines ?? []), attend: trimLines(c?.lines ?? [])})).filter(r => r.when.length || r.name.length || r.attend.length);
}
// 회의 결과 상자 → {heading, box:[{label, lines}]}. 제목 줄은 상자가 든 문단의 글, 없으면 바로 앞 "(n)" 문단.
export function detailsFrom(found) {
  const own = p => kids(p, 'hp:run').flatMap(r => kids(r, 'hp:t')).map(t => textOf(el('x', {}, [t]))).join('').trim();
  return found.boxes.filter(b => !found.boxes.some(o => o !== b && [...walk(o.tbl)].includes(b.tbl))).map(({anchor, tbl}) => {
    let heading = own(anchor);
    if (!heading) {
      const i = found.top.indexOf(anchor);
      for (let j = i - 1; j >= 0 && j >= i - 2; j--) { const t = own(found.top[j]); if (/^\(\d+\)/.test(t)) { heading = t; break; } if (t) break; }
    }
    const box = kids(tbl, 'hp:tr').map(tr => { const [l, c] = kids(tr, 'hp:tc'); return {label: cellLines(l).join('').trim(), lines: trimLines(cellLines(c))}; });
    return {heading, box};
  });
}

export function summaryFromTable(t) {
  const areas = [];
  let area = null;
  for (const row of t.rows) {
    const [a, task, progress, owner] = row;
    if (a || !area) { area = {area: trimLines(a?.lines ?? ['']), rows: []}; areas.push(area); }
    const pr = trimPair(progress?.lines, progress?.paras);
    area.rows.push({task: task ? trimLines(task.lines) : null, progress: pr.lines, paras: pr.paras, owner: owner ? trimLines(owner.lines) : null});
  }
  return areas;
}

// WEEKLY-한글파일다듬기 ⑥(#1034 남은 위험 '참석자만 남은 빈 일정 줄'): 확정본 표에서 시간/내용/장소 칸 하나가 여러 줄에 걸쳐 합쳐져 있고
// 참석 칸만 줄마다 따로인 경우(행사 하나에 참석자 줄이 여럿), 아래 줄은 내용 칸이 없는(합쳐진) 자리라 전에는 {what:'', who:[…]} 줄로 읽혔다.
// 그 줄이 그대로 옮겨지거나(#1034 전 요청 표 통째 복사) 만들어지면 '내용 없이 참석자만 있는 줄'이 되었다. 이제 내용 칸이 위 칸에 합쳐진
// 줄의 참석자는 위 줄(같은 행사)의 참석자에 붙인다. 내용 칸이 실제로 빈 칸인 줄은 지금처럼 따로 읽는다(만들 때 참석자 칸은 비움, requestGrid).
export function requestsFromTable(t) {
  const days = [];
  for (const [day, what, who] of t.rows) {
    if (day || !days.length) days.push({day: trimLines(day?.lines ?? ['']).join(' '), items: []});
    const items = days[days.length - 1].items;
    if (!what && !day && items.length) { items[items.length - 1].who.push(...trimLines(who?.lines ?? [])); continue; }
    const item = {what: trimLines(what?.lines ?? []).join(' '), who: trimLines(who?.lines ?? [])};
    if (item.what || item.who.length) items.push(item);
  }
  return days.filter(d => d.day || d.items.length);
}

export function readReport(pkg, {profile} = {}) {
  const found = findTables(pkg, {profile});
  if (!found.summary) throw new Error(`요약 표(${profile.heads.summaryTable.join(' | ')})를 찾지 못함`);
  const first = found.top.find(p => !kids(p, 'hp:run').some(r => r.children.some(c => c.name === 'hp:tbl')) && textOf(p).trim());
  return {
    title: first ? textOf(first).trim() : '',
    requests: found.request ? requestsFromTable(found.request) : [],
    summary: summaryFromTable(found.summary),
    details: detailsFrom(found),
    rallies: found.rally ? ralliesFromTable(found.rally) : [],
    sites: found.site ? pairsFromTable(found.site) : [],
    orgs: found.org ? pairsFromTable(found.org) : [],
    calendar: found.schedule ? requestsFromTable(found.schedule) : [],
  };
}

// ── 쓰기 ─────────────────────────────────────────────────────────────
// "바뀐 글" 글자 모양: 표 칸 글자 모양과 높이·글꼴이 같고 색만 파란 것(양식에 이미 있는 것만 쓴다. 없으면 표시 없이 씀).
export function findChangedCharPr(header, baseId) {
  const chars = [...walk(header.root)].filter(n => n.name === 'hh:charPr');
  const base = chars.find(c => c.attrs.id === baseId);
  if (!base) return null;
  const font = c => JSON.stringify(kid(c, 'hh:fontRef')?.attrs ?? {});
  const hit = chars.find(c => c !== base && c.attrs.textColor?.toUpperCase() === CHANGED_COLOR && c.attrs.height === base.attrs.height && font(c) === font(base));
  return hit?.attrs.id ?? null;
}

// 확정본 줄의 문단 모양(line.para)을 그대로 쓴 문단. plainParagraphs가 표내부 스타일로 바꿀 때 이 모양(들여쓰기)은 남긴다(번호 달린 모양만 바꿈).
const KEPT_PARA = new WeakSet();
// 붙인 문서에서 그대로 옮긴 노드(문단·표): 표내부 스타일 바꾸기·칸 높이 다시 계산을 하지 않는다(그 문서 모양 그대로).
const EMBEDDED = new WeakSet();
export const isEmbedLine = line => !!line && typeof line === 'object' && 'embed' in line;
function paragraph(proto, line, changedCharPr) {
  const p = el('hp:p', {...proto.attrs});
  const para = line && typeof line === 'object' ? line.para : null;
  if (para != null && para !== '') { p.attrs.paraPrIDRef = String(para); KEPT_PARA.add(p); }
  const baseRun = kids(proto, 'hp:run').find(r => !r.children.some(c => c.name === 'hp:secPr')) ?? kids(proto, 'hp:run')[0];
  const text = line == null ? '' : lineText(line);
  const charPr = isChanged(line) && changedCharPr ? changedCharPr : baseRun.attrs.charPrIDRef;
  p.children.push(el('hp:run', {charPrIDRef: charPr}, text ? [el('hp:t', {}, [{text}])] : []));
  return p;
}
function titleParagraph(proto, text) {
  const p = clone(proto);
  const runs = kids(p, 'hp:run');
  const last = runs[runs.length - 1];
  if (text) last.children.push(el('hp:t', {}, [{text}]));
  return p;
}

function tableProto(anchor) {
  const tbl = [...walk(anchor)].find(n => n.name === 'hp:tbl');
  const [, body] = kids(tbl, 'hp:tr');
  return {tbl, cells: kids(body, 'hp:tc'), cellPara: kids(kid(kids(body, 'hp:tc')[0], 'hp:subList'), 'hp:p')[0]};
}

function cell(protoCell, row, col, rowSpan, lines, changedCharPr, border) {
  const tc = clone(protoCell);
  if (border) tc.attrs.borderFillIDRef = border;
  const sub = kid(tc, 'hp:subList');
  const pProto = kids(sub, 'hp:p')[0];
  const list = lines && lines.length ? lines : [''];
  sub.children = list.map(line => paragraph(pProto, line, changedCharPr));
  kid(tc, 'hp:cellAddr').attrs = {colAddr: String(col), rowAddr: String(row)};
  kid(tc, 'hp:cellSpan').attrs = {colSpan: '1', rowSpan: String(rowSpan)};
  return tc;
}

// grid: [[{lines, rs}|null]] (null = 위 칸에 합쳐짐) → 견본 표 복제본
function fillTable(anchor, grid, changedCharPr) {
  const out = clone(anchor);
  const {tbl, cells} = tableProto(out);
  const [head] = kids(tbl, 'hp:tr');
  const trs = grid.map((row, r) => el('hp:tr', {}, row.map((c, col) => (c ? cell(cells[col], r + 1, col, c.rs, c.lines, changedCharPr, c.border) : null)).filter(Boolean)));
  tbl.children = tbl.children.filter(c => c.name !== 'hp:tr').concat([head, ...trs]);
  tbl.attrs.rowCnt = String(grid.length + 1);
  return out;
}

// 합친 칸(null) 줄 수 세기: 위에서 시작한 칸의 rs = 1 + 아래 null 수
function spans(column) {
  const out = column.map(c => (c ? {...c, rs: 1} : null));
  let open = -1;
  out.forEach((c, i) => { if (c) open = i; else if (open >= 0) out[open].rs++; else out[i] = {lines: [], rs: 1}; });
  return out;
}

// 줄 + 줄마다 문단 모양 번호 → 문단을 만들 줄({text, changed?, para}). 번호가 없는 줄은 그대로(칸 견본 모양).
export const withParas = (lines = [], paras = []) => lines.map((line, i) => (paras?.[i] != null && paras[i] !== '' ? {...(typeof line === 'string' ? {text: line} : line), para: String(paras[i])} : line));
export function summaryGrid(summary) {
  const cols = [[], [], [], []];
  for (const area of summary) {
    area.rows.forEach((row, i) => {
      cols[0].push(i === 0 ? {lines: area.area} : null);
      cols[1].push(row.task === null ? null : {lines: row.task});
      cols[2].push({lines: withParas(row.progress, row.paras)});
      cols[3].push(row.owner === null ? null : {lines: row.owner});
    });
  }
  if (!cols[0].length) return [[{lines: [], rs: 1}, {lines: [], rs: 1}, {lines: [], rs: 1}, {lines: [], rs: 1}]];
  const fixed = cols.map(spans);
  return fixed[0].map((_, r) => fixed.map(c => c[r]));
}

export function requestGrid(requests) {
  const rows = [];
  for (const day of requests) {
    const items = day.items.length ? day.items : [{what: '', who: []}];
    // 내용 없는 줄(일정 없는 날)은 참석자 칸도 비운다(WEEKLY-출력정리 ⑦, 2026-10-23 12:43).
    items.forEach((item, i) => rows.push([i === 0 ? {lines: [day.day]} : null, {lines: [item.what]}, {lines: String(item.what ?? '').trim() ? item.who : []}]));
  }
  if (!rows.length) rows.push([{lines: []}, {lines: []}, {lines: []}]);
  const cols = [0, 1, 2].map(c => spans(rows.map(r => r[c])));
  return rows.map((_, r) => cols.map(c => c[r]));
}
// WEEKLY-주말칸색(요청함 11/08 15:19): 5. 주요 일정 표의 토·일 줄은 날짜 칸만 연회색 바탕(확정본처럼 — 확정본은 평일 날짜 칸과 테두리가
// 같고 바탕만 #F2F2F2 인 칸 모양을 쓴다). 내용·참석자 칸은 그대로. 여러 날 일정 줄('11.14.(토)~11.15.(일)')은 적힌 요일이 모두 토·일일 때만.
// weekendFill = 날짜 칸 견본 테두리(baseId)와 바탕만 다른 연회색 칸 모양 번호. 양식 머리에 있으면 그것을, 없으면 같은 테두리에 바탕
// WEEKEND_FACE 를 더한 칸 모양 하나를 머리에 더한다(그때만 머리가 바뀜). 견본 칸 모양을 못 찾으면 null(칠하지 않음).
export const WEEKEND_FACE = '#F2F2F2';
export {isWeekendLabel};
const isLightGray = c => { const m = /^#([0-9A-F]{2})\1\1$/i.exec(String(c ?? '')); return !!m && parseInt(m[1], 16) >= 0xD0 && parseInt(m[1], 16) < 0xFF; };
const faceOf = b => [...walk(b)].find(n => n.name === 'hc:winBrush')?.attrs.faceColor;
export function weekendFill(header, baseId) {
  const list = [...walk(header.root)].find(n => n.name === 'hh:borderFills');
  if (!list) return null;
  const fills = kids(list, 'hh:borderFill');
  const base = fills.find(b => b.attrs.id === String(baseId));
  if (!base) return null;
  if (isLightGray(faceOf(base))) return base.attrs.id;
  const sigOf = n => ('text' in n ? n.text : [n.name, Object.entries(n.attrs).filter(([k]) => k !== 'id'), n.children.filter(c => c.name !== 'hc:fillBrush').map(sigOf)]);
  const want = JSON.stringify(sigOf(base));
  const near = c => Math.abs(parseInt(c.slice(1, 3), 16) - parseInt(WEEKEND_FACE.slice(1, 3), 16));
  const hits = fills.filter(b => b !== base && isLightGray(faceOf(b)) && JSON.stringify(sigOf(b)) === want).sort((a, b) => near(faceOf(a)) - near(faceOf(b)));
  if (hits.length) return hits[0].attrs.id;
  const add = clone(base);
  add.attrs.id = String(Math.max(0, ...fills.map(b => Number(b.attrs.id) || 0)) + 1);
  const oldBrush = kid(base, 'hc:fillBrush');
  const hatch = oldBrush ? [...walk(oldBrush)].find(n => n.name === 'hc:winBrush')?.attrs.hatchColor : null;
  add.children = add.children.filter(c => c.name !== 'hc:fillBrush').concat([el('hc:fillBrush', {}, [el('hc:winBrush', {faceColor: WEEKEND_FACE, hatchColor: hatch ?? '#999999', alpha: '0'})])]);
  list.children.push(add);
  list.attrs.itemCnt = String(kids(list, 'hh:borderFill').length);
  return add.attrs.id;
}
// grid(requestGrid 결과)의 토·일 줄 날짜 칸(첫 칸)에 칸 모양 번호를 붙인다. 바뀐 grid 를 돌려준다(원본은 그대로).
export function shadeWeekends(grid, fillId) {
  if (!fillId) return grid;
  return grid.map(row => (row[0] && isWeekendLabel(lineText(row[0].lines?.[0] ?? '')) ? [{...row[0], border: fillId}, ...row.slice(1)] : row));
}

// 병합 없는 표: rows = [[줄 목록, …]]
export function plainGrid(rows, cols) {
  const out = rows.map(r => r.map(lines => ({lines, rs: 1})));
  return out.length ? out : [Array.from({length: cols}, () => ({lines: [], rs: 1}))];
}

// 산하조직·투쟁 사업장 표(2열): 줄마다 확정본의 테두리를 따른다(2단계 — 확정본은 조직 묶음 사이에 굵은 선, 같은 조직이
// 여러 줄이면 위 선 없음, 바깥 왼쪽·오른쪽은 굵은 선). 테두리 번호는 양식 머리(header.xml)에 있는 것만 쓰고 새로 만들지 않는다.
// 내 담당 조직만 남기면 위 줄이 빠진 줄이 생기는데(cutAbove), 그 줄의 위 선이 '없음'이면 위 선만 다른 양식 안의 테두리로 바꾼다
// (그런 테두리가 양식에 없으면 그대로 둠). 테두리 정보가 없는 줄(사람이 더한 줄 등)은 견본 줄 테두리를 쓴다.
export function borderTools(header) {
  const fills = new Map([...walk(header.root)].filter(n => n.name === 'hh:borderFill').map(b => [b.attrs.id, b]));
  const sig = (b, skip) => JSON.stringify([Object.entries(b.attrs).filter(([k]) => k !== 'id'), b.children.filter(c => c.name !== skip).map(c => toSig(c))]);
  const toSig = n => ('text' in n ? n.text : [n.name, Object.entries(n.attrs), n.children.map(toSig)]);
  const top = b => kid(b, 'hh:topBorder')?.attrs ?? {};
  return {
    known: id => !!id && fills.has(id),
    closeTop(id) {
      const b = fills.get(id);
      if (!b || top(b).type !== 'NONE') return id;
      const want = sig(b, 'hh:topBorder');
      const hits = [...fills.values()].filter(o => o !== b && top(o).type && top(o).type !== 'NONE' && sig(o, 'hh:topBorder') === want);
      const bottom = kid(b, 'hh:bottomBorder')?.attrs ?? {};
      return (hits.find(o => top(o).type === bottom.type && top(o).width === bottom.width) ?? hits[0])?.attrs.id ?? id;
    },
  };
}
export function pairGrid(list, tools) {
  const border = (row, i) => {
    const id = row.borders?.[i];
    if (!tools?.known(id)) return undefined;
    return row.cutAbove ? tools.closeTop(id) : id;
  };
  const out = list.map(row => [{lines: row.org, rs: 1, border: border(row, 0)}, {lines: withParas(row.status, row.paras), rs: 1, border: border(row, 1)}]);
  return out.length ? out : [[{lines: [], rs: 1}, {lines: [], rs: 1}]];
}

// 줄의 문단 모양 번호는 양식 머리(header.xml)에 있는 것만 쓴다(없는 번호는 견본 모양으로). 새 문단 모양은 만들지 않는다.
function withKnownParas(data, known) {
  const fix = paras => (Array.isArray(paras) ? paras.map(id => (id != null && known.has(String(id)) ? String(id) : null)) : paras);
  const out = {...data};
  if (data.summary) out.summary = data.summary.map(a => ({...a, rows: a.rows.map(r => ({...r, paras: fix(r.paras)}))}));
  for (const k of ['orgs', 'sites']) if (data[k]) out[k] = data[k].map(r => ({...r, paras: fix(r.paras)}));
  return out;
}

// 회의 결과 상자: 견본(1줄 2칸)을 칸 이름 수만큼 늘린다.
function fillBox(anchor, box, changedCharPr) {
  const out = clone(anchor);
  const tbl = [...walk(out)].find(n => n.name === 'hp:tbl');
  const [proto] = kids(tbl, 'hp:tr');
  const [labelCell, bodyCell] = kids(proto, 'hp:tc');
  const rows = box.length ? box : [{label: '', lines: []}];
  const trs = rows.map((row, r) => el('hp:tr', {}, [cell(labelCell, r, 0, 1, row.label ? [row.label] : [], null), cell(bodyCell, r, 1, 1, row.lines, changedCharPr)]));
  tbl.children = tbl.children.filter(c => c.name !== 'hp:tr').concat(trs);
  tbl.attrs.rowCnt = String(trs.length);
  return out;
}

// WEEKLY-출력정리 ①(2026-10-23 사용자 지적 12:25): 칸 문단은 자동 번호·글머리표 없이 표내부 스타일(Ctrl+8, docs/hwp-style-map.md 2절)로 쓴다.
// 원인: 칸 견본 문단은 확정본의 그 칸 첫 문단 속성(paraPrIDRef)을 그대로 복제한다. 확정본 칸 첫 문단이 한글 "문단 번호"(paraPr의
// hh:heading type=NUMBER·BULLET·OUTLINE)였으면 그 칸에 쓰는 모든 줄이 1. 2. 3.… 번호를 달았다(글에 이미 '1. 개요'·'- …' 표시가 있어 겹침).
// 고침: 모든 표 칸 문단(요청·요약·집회·투쟁 사업장·산하조직·주요 일정 표, 회의 결과 상자)은 styleIDRef = 표내부. 문단 모양은 견본 것을 쓰되
// 번호·글머리표가 있으면 표내부 스타일의 기본 문단 모양(번호 없는 것)으로 바꾼다(가운데 맞춤 같은 견본 모양은 번호가 없을 때만 남음).
// 새 문단 모양은 만들지 않는다(표내부 기본 모양에도 번호가 있으면 바탕글 기본 모양, 그것도 있으면 그대로 둠). 글자 모양(바뀐 줄 파란 글씨)은
// 건드리지 않는다. 표 밖 문단(1. / 1) / (1) / ① 제목·바탕글)은 양식 그대로 둔다(2026-10-23 사용자 확인 12:26).
export const CELL_STYLE = '표내부';
const NUMBERED = new Set(['NUMBER', 'BULLET', 'OUTLINE']);
export function paraNumbering(header) {
  const out = new Map();
  for (const n of walk(header.root)) if (n.name === 'hh:paraPr') { const h = [...walk(n)].find(x => x.name === 'hh:heading'); out.set(n.attrs.id, h?.attrs.type ?? 'NONE'); }
  return out;
}
export function plainParagraphs(root, header) {
  const numbering = paraNumbering(header), styles = headerStyles(header);
  const numbered = id => NUMBERED.has(numbering.get(id) ?? 'NONE');
  const cellStyle = styles.find(st => st.name === CELL_STYLE), base = styles.find(st => st.id === '0') ?? styles[0];
  const clean = style => [style?.paraPr, base?.paraPr].find(id => id != null && !numbered(id));
  const visit = (node, inCell) => {
    if (EMBEDDED.has(node)) return;
    if (node.name === 'hp:p' && inCell) {
      if (cellStyle && node.attrs.styleIDRef !== cellStyle.id) { node.attrs.styleIDRef = cellStyle.id; if (!numbered(cellStyle.paraPr) && !KEPT_PARA.has(node)) node.attrs.paraPrIDRef = cellStyle.paraPr; }
      if (numbered(node.attrs.paraPrIDRef)) { const id = clean(styles.find(st => st.id === node.attrs.styleIDRef)); if (id != null) node.attrs.paraPrIDRef = id; }
    }
    for (const c of node.children ?? []) if (c && typeof c === 'object' && 'name' in c) visit(c, inCell || node.name === 'hp:tc');
  };
  visit(root, false);
}

// 글자 색 바꾸기(요청함 12/5): 양식 글자 모양(charPr)을 그대로 두고 색만 다른 글자 모양을 가져온다. 같은 모양이 이미 있으면 그것을, 없으면 복제해
// 머리(header.xml)에 더한다 → 원래 모양을 쓰는 다른 글(표 밖 본문·제목)의 색은 바뀌지 않는다. 밑줄 등 색 밖의 모양은 복제라 그대로.
export function colorizer(header) {
  const list = [...walk(header.root)].find(n => n.name === 'hh:charProperties');
  const cache = new Map();
  let added = 0;
  const sig = (n, skip) => JSON.stringify(('text' in n) ? n.text : [n.name, Object.entries(n.attrs).filter(([k]) => !skip.includes(k)), n.children.map(c => sig(c, []))]);
  const use = (id, color) => {
    if (!list || id == null) return id;
    const key = `${id}|${color}`;
    if (cache.has(key)) return cache.get(key);
    const chars = kids(list, 'hh:charPr');
    const base = chars.find(c => c.attrs.id === String(id));
    let out = String(id);
    if (base && String(base.attrs.textColor ?? '').toUpperCase() !== color.toUpperCase()) {
      const want = sig(base, ['id', 'textColor']);
      const hit = chars.find(c => c !== base && String(c.attrs.textColor ?? '').toUpperCase() === color.toUpperCase() && sig(c, ['id', 'textColor']) === want);
      if (hit) out = hit.attrs.id;
      else {
        const add = clone(base);
        add.attrs.id = String(Math.max(0, ...chars.map(c => Number(c.attrs.id) || 0)) + 1);
        add.attrs.textColor = color;
        list.children.push(add);
        list.attrs.itemCnt = String(kids(list, 'hh:charPr').length);
        added++; out = add.attrs.id;
      }
    }
    cache.set(key, out);
    return out;
  };
  return {use, get added() { return added; }};
}
// V91-BR2(이슈 3763): 표 칸 글의 굵게 표기(**글**, cell-format.mjs) → 굵은 글자. 양식 글자 모양(charPr)을 복제해 <hh:bold/>만 더한 모양을
// 머리에 더한다(같은 모양이 이미 있으면 그 번호). 색·크기·글꼴은 원래 모양 그대로. 붙인 문서(EMBEDDED)는 건드리지 않는다.
export function bolder(header) {
  const list = [...walk(header.root)].find(n => n.name === 'hh:charProperties');
  const cache = new Map();
  let added = 0;
  const sig = n => JSON.stringify(('text' in n) ? n.text : [n.name, Object.entries(n.attrs).filter(([k]) => k !== 'id').sort(), n.children.map(sig)]);
  const use = id => {
    if (!list || id == null) return id;
    if (cache.has(String(id))) return cache.get(String(id));
    const chars = kids(list, 'hh:charPr');
    const base = chars.find(c => c.attrs.id === String(id));
    let out = String(id);
    if (base && !kid(base, 'hh:bold')) {
      const want = clone(base);
      const at = want.children.findIndex(c => c?.name === 'hh:underline' || c?.name === 'hh:strikeout' || c?.name === 'hh:outline' || c?.name === 'hh:shadow');
      want.children.splice(at < 0 ? want.children.length : at, 0, el('hh:bold'));
      const hit = chars.find(c => c !== base && sig(c) === sig(want));
      if (hit) out = hit.attrs.id;
      else {
        want.attrs.id = String(Math.max(0, ...chars.map(c => Number(c.attrs.id) || 0)) + 1);
        list.children.push(want);
        list.attrs.itemCnt = String(kids(list, 'hh:charPr').length);
        added++; out = want.attrs.id;
      }
    }
    cache.set(String(id), out);
    return out;
  };
  return {use, get added() { return added; }};
}
// 글 한 덩이(hp:run 하나, 글 hp:t 하나)에 짝이 맞는 ** 가 있으면 굵은 덩이·보통 덩이로 나눈다. 그 밖의 덩이(그림·칸·여러 글)는 그대로.
export function boldRuns(root, bold) {
  const visit = node => {
    if (EMBEDDED.has(node) || !Array.isArray(node.children)) return;
    if (node.name === 'hp:p') {
      node.children = node.children.flatMap(run => {
        if (run?.name !== 'hp:run' || run.children.length !== 1 || run.children[0]?.name !== 'hp:t' || !run.children[0].children.every(c => c && 'text' in c)) return [run];
        const text = textOf(run.children[0]), parts = lineRuns(text);
        if (!parts.some(r => r.bold)) return [run];
        return parts.filter(r => r.text).map(r => el('hp:run', {...run.attrs, charPrIDRef: r.bold ? bold.use(run.attrs.charPrIDRef) : run.attrs.charPrIDRef}, [el('hp:t', {}, [{text: r.text}])]));
      });
    }
    for (const c of node.children) if (c && typeof c === 'object' && 'name' in c) visit(c);
  };
  visit(root);
}
// 표 칸(hp:tc) 안 모든 글(칸 안 칸 포함)의 글자 모양을 검정으로. 붙인 문서(EMBEDDED)는 그 문서 모양 그대로 둔다.
export function blackenCells(root, paint) {
  const visit = (node, inCell) => {
    if (EMBEDDED.has(node)) return;
    if (node.name === 'hp:run' && inCell && node.attrs.charPrIDRef != null) node.attrs.charPrIDRef = paint.use(node.attrs.charPrIDRef, CELL_TEXT_COLOR);
    for (const c of node.children ?? []) if (c && typeof c === 'object' && 'name' in c) visit(c, inCell || node.name === 'hp:tc');
  };
  visit(root, false);
}

// 빈 서식 + 보고 자료 → .hwpx 묶음. 글자 모양·문단 모양·표 테두리는 빈 서식의 것만 쓴다(새로 만들지 않음).
// 차례·빈 줄은 상집보고 확정본과 사용자가 한글에서 고친 판(2026-10-21)을 따른다: 제목 다음 빈 줄 → 일시 → 빈 줄, 요청 표 다음 빈 줄.
// 칸 높이·표 크기는 글 양으로 다시 계산한다(layout.mjs).
export function buildReport(template, data, {profile} = {}) {
  needProfile(profile);
  const pkg = clonePkg(template);
  const {sec, protos} = readPrototypes(pkg, {profile});
  const header = readXml(pkg, 'Contents/header.xml');
  data = withKnownParas(data, new Set(paraNumbering(header).keys()));
  const cellCharPr = kids(tableProto(protos.summaryTable).cellPara, 'hp:run')[0]?.attrs.charPrIDRef;
  const changed = findChangedCharPr(header, cellCharPr);
  const borders = borderTools(header);
  const S = profile.titles;
  // WEEKLY-주말칸색: 토·일 날짜 칸 모양(양식에 없어 더했으면 머리를 다시 쓴다 — 토·일 줄이 있을 때만 찾는다).
  let headerChanged = false;
  const weekendCell = () => {
    if (!(data.calendar ?? []).some(d => isWeekendLabel(d.day))) return null;
    const baseId = tableProto(protos.scheduleTable).cells[0]?.attrs.borderFillIDRef;
    const before = kids([...walk(header.root)].find(n => n.name === 'hh:borderFills') ?? el('x'), 'hh:borderFill').length;
    const id = weekendFill(header, baseId);
    headerChanged ||= kids([...walk(header.root)].find(n => n.name === 'hh:borderFills') ?? el('x'), 'hh:borderFill').length !== before;
    return id;
  };
  const blank = () => paragraph(protos.body, '');
  const lines = (proto, list) => (list?.length ? list.map(line => paragraph(proto, line, changed)) : [blank()]);
  // S67-29: 논의 요청 줄 중 붙인 문서({embed})는 그 문서 문단을 그대로(모양은 머리에 더함 → 머리를 다시 씀).
  const embedded = {lost: new Set(), count: 0};
  const discussBody = list => {
    if (!list?.length) return [blank()];
    return list.flatMap(line => {
      if (!isEmbedLine(line)) return [paragraph(protos.body, line, changed)];
      const {nodes, lost} = embedDoc(header, line.embed, {bodyWidth: bodyWidthOf(sec.root)});
      for (const n of nodes) for (const x of walk(n)) if (x.name === 'hp:p' || x.name === 'hp:tbl') EMBEDDED.add(x);
      for (const l of lost) embedded.lost.add(l);
      embedded.count++; headerChanged = true;
      return nodes;
    });
  };
  // (n) 세부 내용 소제목: 앱 화면 (n) 머리와 같은 초록(양식의 '작은 제목' 글자 모양에서 색만 바꾼 것). 다른 제목 단계는 양식 그대로.
  const paint = colorizer(header);
  const detailHead = text => { const p = paragraph(protos.small, text); for (const r of kids(p, 'hp:run')) r.attrs.charPrIDRef = paint.use(r.attrs.charPrIDRef, DETAIL_HEADING_COLOR); return p; };
  const details = (data.details ?? []).flatMap(d => [detailHead(d.heading ?? ''), fillBox(protos.boxTable, d.box ?? [], changed), blank()]);
  const body = [
    titleParagraph(protos.title, data.title ?? ''),
    blank(),
    paragraph(protos.body, data.date ? `■ 일시 : ${data.date}` : ''),
    blank(),
    paragraph(protos.big, S.requests),
    paragraph(protos.small, S.requestTable),
    fillTable(protos.requestTable, requestGrid(data.requests ?? []), changed),
    paragraph(protos.small, ''), // 사용자가 한글에서 더한 빈 줄(요청 표와 "2) 주요 일정" 사이, 작은 제목 문단)
    paragraph(protos.small, S.schedule),
    ...lines(protos.body, data.schedule),
    paragraph(protos.small, S.discuss),
    ...discussBody(data.discuss),
    paragraph(protos.big, S.work),
    paragraph(protos.small, S.summaryTable),
    fillTable(protos.summaryTable, summaryGrid(data.summary ?? []), changed),
    blank(),
    paragraph(protos.small, S.details),
    blank(),
    ...details,
    paragraph(protos.big, S.struggle),
    paragraph(protos.mid, S.rallyTable),
    fillTable(protos.rallyTable, plainGrid((data.rallies ?? []).map(r => [r.when, r.name, r.attend]), 3), changed),
    blank(),
    paragraph(protos.mid, S.siteTable),
    fillTable(protos.siteTable, pairGrid(data.sites ?? [], borders), changed),
    blank(),
    paragraph(protos.big, S.orgs),
    paragraph(protos.mid, S.orgTable),
    fillTable(protos.orgTable, pairGrid(data.orgs ?? [], borders), changed),
    blank(),
    paragraph(protos.mid, S.orgNotes),
    ...lines(protos.body, data.orgNotes),
    paragraph(protos.big, S.calendar),
    fillTable(protos.scheduleTable, shadeWeekends(requestGrid(data.calendar ?? []), weekendCell()), changed),
    // 확정본처럼 표 아래 빈 줄 하나 뒤에 "※ 휴가" 줄(WEEKLY-주요일정: 확정본·개인본 6주치 모두 표 → 빈 줄 → ※ 줄).
    ...((data.calendarNotes ?? []).length ? [blank(), ...data.calendarNotes.map(line => paragraph(protos.note, line, changed))] : []),
    blank(),
  ];
  sec.root.children = body;
  plainParagraphs(sec.root, header);
  const bold = bolder(header);
  boldRuns(sec.root, bold);
  blackenCells(sec.root, paint);
  headerChanged ||= paint.added > 0 || bold.added > 0;
  renumber(sec.root);
  const metrics = headerMetrics(header);
  for (const tbl of [...walk(sec.root)].filter(n => n.name === 'hp:tbl' && !EMBEDDED.has(n))) layoutTable(tbl, metrics);
  setXml(pkg, 'Contents/section0.xml', sec);
  if (headerChanged) setXml(pkg, 'Contents/header.xml', header);
  return {pkg, changedCharPr: changed, embedded: {count: embedded.count, lost: [...embedded.lost]}};
}

// 항목 제목 글(번호 포함)은 profile.titles(자리 → 제목)가 준다. 자리 차례는 위 buildReport 본문 차례(form-profile.mjs ROLES).
// S46-27(2026-10-31 사용자 결정): 요청 절 = 요청 표 · 일정 줄 · 논의 요청 줄(확정본 양식에 없던 논의 요청은 일정 줄 뒤에 같은 모양).

// 보고 자료 안의 모든 글(검사용)
export function reportTexts(data) {
  const out = [data.title, data.date, ...(data.schedule ?? []), ...(data.discuss ?? []).filter(l => !isEmbedLine(l)), ...(data.orgNotes ?? []), ...(data.calendarNotes ?? [])];
  for (const d of [...(data.requests ?? []), ...(data.calendar ?? [])]) { out.push(d.day); for (const i of d.items) out.push(i.what, ...i.who); }
  for (const a of data.summary ?? []) { out.push(...a.area); for (const r of a.rows) out.push(...(r.task ?? []), ...r.progress.map(lineText), ...(r.owner ?? [])); }
  for (const d of data.details ?? []) { out.push(d.heading); for (const b of d.box ?? []) out.push(b.label, ...b.lines.map(lineText)); }
  for (const r of data.rallies ?? []) out.push(...r.when, ...r.name, ...r.attend);
  for (const r of [...(data.sites ?? []), ...(data.orgs ?? [])]) out.push(...r.org, ...r.status.map(lineText));
  return out.filter(Boolean).map(lineText);
}

// 빈 서식 검사용 원본 글 조각: 문장 전체 + 한글 3글자 이상 낱말(양식 글자에 들어 있는 낱말은 뺌). 빈 서식에 하나라도 남으면 실패.
export const reportWords = (report, {profile} = {}) => {
  needProfile(profile);
  const LABEL_TEXT = [...profile.formLabels, ...profile.boxLabels].join(' ');
  const texts = reportTexts(report).filter(t => !profile.boxLabels.includes(t));
  const words = texts.flatMap(t => t.split(/[^가-힣A-Za-z0-9]+/)).filter(w => /[가-힣]/.test(w) && [...w].length >= 3 && !LABEL_TEXT.includes(w));
  return [...new Set([...texts, ...words])];
};

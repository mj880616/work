// BARGAIN ⑥(요청 4399번 '반기 교섭현황 보고 표로 내보내기 쉬운 구조', 설계 docs/design/bargaining-cases.md 6절): 반기 보고 표 계산의 유일한 정의.
// DOM·네트워크 없음(node --test). 화면 표·[표 복사]·[엑셀 받기]가 모두 이 결과 하나를 쓴다.
import {startDay, settleDay, kindName, statusName, isIsoDate, KINDS} from './bargaining-model.mjs';

export const REPORT_COLUMNS = Object.freeze(['조직명', '교섭 구분', '교섭 상대', '요구안', '사측입장', '합의안', '개시일', '진행상황', '타결일']);

// 상반기 = 1.1~6.30, 하반기 = 7.1~12.31.
export function halfPeriod(year, half) {
  const y = Number(year);
  if (!Number.isInteger(y) || y < 2000 || y > 2100) return null;
  return half === 2 ? {from: `${y}-07-01`, to: `${y}-12-31`} : {from: `${y}-01-01`, to: `${y}-06-30`};
}
// 오늘이 든 반기.
export function currentHalf(today) {
  if (!isIsoDate(today)) return null;
  return {year: Number(today.slice(0, 4)), half: Number(today.slice(5, 7)) <= 6 ? 1 : 2};
}
// '2026-03-12' → '2026.3.12'
export const reportDay = v => (isIsoDate(v) ? `${v.slice(0, 4)}.${Number(v.slice(5, 7))}.${Number(v.slice(8, 10))}` : '');

// 표 줄: 기간 안에 '개시일 ~ 타결일(없으면 오늘)'이 걸친 교섭 건(휴지통 제외, 개시일 없는 건 제외).
// 순서 = 조직 관리 순서(orgs 차례, 목록에 없는 조직은 뒤에 이름순) → 연도 → 구분(임협·단협·보충협약·원하청).
// orgs = [{id, name}](화면 순서). 반환 [{id, org, kind, counterpart, demand, employer, agreed, start, status, settle, tentative}].
export function halfYearRows(cases, orgs, {from, to, today}) {
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) return [];
  const order = new Map((orgs ?? []).map((o, i) => [o.id, i]));
  const names = new Map((orgs ?? []).map(o => [o.id, String(o.name ?? '')]));
  const kindOrder = new Map(KINDS.map(([k], i) => [k, i]));
  const end = isIsoDate(today) ? today : to;
  const rows = [];
  for (const c of cases ?? []) {
    if (!c || c.deleted_at) continue;
    const start = startDay(c);
    if (!start) continue;
    const settle = settleDay(c);
    const last = settle ? settle.day : (end > start ? end : start);
    if (start > to || last < from) continue;
    rows.push({id: c.id, orgId: c.organization_id, org: names.get(c.organization_id) ?? String(c.organization_name ?? ''), year: Number(c.year) || 0, kindKey: c.kind,
      kind: kindName(c.kind), counterpart: c.counterpart || '', demand: c.demand_summary || '', employer: c.employer_summary || '', agreed: c.agreed_summary || '',
      start, status: statusName(c.status), settle: settle ? settle.day : '', tentative: !!settle?.tentative});
  }
  const pos = r => (order.has(r.orgId) ? order.get(r.orgId) : Number.MAX_SAFE_INTEGER);
  rows.sort((a, b) => pos(a) - pos(b) || (pos(a) === Number.MAX_SAFE_INTEGER ? a.org.localeCompare(b.org, 'ko') : 0)
    || a.year - b.year || (kindOrder.get(a.kindKey) ?? 9) - (kindOrder.get(b.kindKey) ?? 9) || a.start.localeCompare(b.start) || String(a.id).localeCompare(String(b.id)));
  return rows;
}
// 줄 하나 → 칸 글자 9개(REPORT_COLUMNS 차례).
export const rowCells = r => [r.org, r.kind, r.counterpart, r.demand, r.employer, r.agreed, reportDay(r.start), r.status, r.settle ? reportDay(r.settle) + (r.tentative ? '(잠정)' : '') : ''];

const escHtml = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
// [표 복사]용 HTML 표(한글·엑셀에 표로 붙음) — 칸 안 줄바꿈은 <br>.
export function tableHtml(rows, title = '') {
  const cell = (tag, v) => `<${tag}>${escHtml(v).replace(/\r?\n/g, '<br>')}</${tag}>`;
  return `<table border="1" style="border-collapse:collapse">${title ? `<caption>${escHtml(title)}</caption>` : ''}<thead><tr>${REPORT_COLUMNS.map(c => cell('th', c)).join('')}</tr></thead>`
    + `<tbody>${rows.map(r => `<tr>${rowCells(r).map(v => cell('td', v)).join('')}</tr>`).join('')}</tbody></table>`;
}
// [표 복사]의 글자판: 탭 구분, 칸 안 줄바꿈·탭은 빈칸으로.
export function tableTsv(rows) {
  const clean = v => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  return [REPORT_COLUMNS, ...rows.map(rowCells)].map(line => line.map(clean).join('\t')).join('\n');
}

// [엑셀 받기]: 최소 .xlsx(SpreadsheetML) 묶음 항목들. 글자는 칸 안 글자(inlineStr)로 — 공유 문자열 표 없음. 묶기는 weekly-hwpx/zip.mjs writeZip.
const escXml = v => String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
const colName = i => String.fromCharCode(65 + i);
export function xlsxEntries(rows, {sheet = '교섭 현황'} = {}) {
  const lines = [REPORT_COLUMNS, ...rows.map(rowCells)];
  const sheetRows = lines.map((line, r) => `<row r="${r + 1}">${line.map((v, c) => `<c r="${colName(c)}${r + 1}" t="inlineStr"${r === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${escXml(v)}</t></is></c>`).join('')}</row>`).join('');
  const name = escXml(String(sheet).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet1');
  return [
    {name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>', store: true},
    {name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>', store: true},
    {name: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${name}" sheetId="1" r:id="rId1"/></sheets></workbook>`, store: true},
    {name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>', store: true},
    {name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs></styleSheet>', store: true},
    {name: 'xl/worksheets/sheet1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`, store: true},
  ];
}
// 받을 파일 이름: '교섭 현황 2026 상반기.xlsx' | '교섭 현황 2026.1.1-2026.3.31.xlsx'
export function reportFileName({from, to, year, half}) {
  return half ? `교섭 현황 ${year} ${half === 2 ? '하반기' : '상반기'}.xlsx` : `교섭 현황 ${reportDay(from)}-${reportDay(to)}.xlsx`;
}

// 음식 영양 참고 표 넣기 (FOODLOAD, 요청 #4424, 설계 docs/design/food-ref-load.md 4절, 사용자 결정 2026-12-14 "가가").
// 승인형 DB workflow(db-migration-apply.yml)의 mode `ref-check`(시험 적용까지)·`ref-load`(실제 넣기)가 부른다.
//
// 지키는 것
// - 대상 표는 public.app_food_ref 하나로 고정(아래 상수). 자료 목록 파일·입력으로 바꿀 수 없다.
// - DDL·GRANT·정책·함수 없음. 쓰는 SQL은 고정 틀의 insert … on conflict (code) do update 하나뿐이고,
//   자료 값은 jsonb_to_recordset에 넘기는 JSON 글자 하나로만 들어간다(달러 따옴표 꼬리표는 자료에 없는 것을 고름).
// - 저장소에는 자료 원본·변환 결과를 두지 않는다(설계 17번). 자료 목록 파일(주소·지문·줄 수 범위·칸 대응)만 둔다.
// - 받은 파일의 SHA-256이 자료 목록 파일과 다르면 멈춘다. plan과 run이 각각 받아 같은 지문인지 본다.
// - 로그·summary에는 개수·지문·칸 이름(공개 표준 항목명)만 쓰고 자료 값·SQL 본문은 쓰지 않는다.
// - 하나라도 실패하면 멈추고 자동으로 되돌리지 않는다. 되돌리기는 docs/food-ref-load.rollback.sql(SQL Editor 전용).
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DbQueryError, queryErrorSummary } from './db-query.mjs';

export const TARGET_TABLE = 'public.app_food_ref';
export const SOURCE = 'mfds';
export const MANIFEST_PATH = 'supabase/ref-data/food-ref.manifest.json';
export const ROLLBACK_PATH = 'docs/food-ref-load.rollback.sql';
export const REF_MODES = ['ref-check', 'ref-load'];
export const ALLOWED_HOSTS = ['www.data.go.kr', 'data.go.kr', 'various.foodsafetykorea.go.kr'];
export const MAX_FILE_BYTES = 64 * 1024 * 1024;
export const BATCH_ROWS = 2000;
export const BATCH_BYTES = 450 * 1024;
const COLUMN_KEYS = ['code', 'name', 'base', 'serving', 'kcal', 'carb', 'protein', 'fat', 'kind'];
const REQUIRED_COLUMNS = ['code', 'name', 'base', 'kcal', 'carb', 'protein', 'fat', 'kind'];

// 고정 이유 글. 오류 원문·자료 값은 summary에 쓰지 않는다.
export const REF_REASONS = {
  manifest: '자료 목록 파일 모양 위반(알 수 없는 칸·허용 밖 값)',
  host: '내려받기 주소가 https 허용 호스트가 아님',
  'needs-url': '자료 목록 파일에 내려받기 주소가 아직 없음(자리표시)',
  'needs-hash': '자료 목록 파일에 지문(SHA-256)이 아직 없음 — 이번에 잰 값을 확인해 자료 목록 파일에 넣는 PR 필요',
  'hash-mismatch': '받은 파일의 SHA-256이 자료 목록 파일과 다름(파일이 바뀌었거나 다른 파일)',
  download: '내려받기 실패(HTTP 상태·연결·시간 초과)',
  redirect: '내려받기 주소가 허용 밖으로 넘어가거나 넘김이 너무 많음',
  'too-large': '받은 파일이 64 MiB를 넘음',
  'html-page': '파일 대신 웹 페이지가 옴(로그인·세션이 필요한 주소일 수 있음 — 사용자 결정 3번 질문 필요)',
  encoding: '글자 인코딩을 읽지 못함',
  csv: 'CSV 모양 위반(따옴표 짝 등)',
  header: '필요한 칸 이름이 파일 머리줄에 없음(아래 머리줄 확인)',
  'row-range': '넣을 줄 수가 자료 목록 파일의 기대 범위 밖',
  precheck: '사전 확인 실패(표 없음·RLS·정책·권한 조건이 빈 표 migration 사후 확인과 다름)',
  count: '줄 수 응답 형식 위반',
  'write-response': '쓰기 요청이 결과 행을 돌려줌',
  'trial-left-rows': '시험 적용(취소) 뒤 줄 수가 달라짐',
  verify: '넣은 묶음의 값 확인 실패(넣은 줄 수가 묶음과 다름)',
  'plan-changed': 'plan 때와 run 때 자료 결과가 다름',
};
export class RefLoadError extends Error {
  constructor(reason, detail = null) {
    super(Object.hasOwn(REF_REASONS, reason) ? reason : 'manifest');
    this.name = 'RefLoadError';
    this.reason = Object.hasOwn(REF_REASONS, reason) ? reason : 'manifest';
    this.detail = detail; // 공개해도 되는 값만(지문·개수·칸 이름)
  }
}

// --- 자료 목록 파일 -------------------------------------------------------------
const plainObject = v => v && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (obj, keys, optional = []) => plainObject(obj)
  && Object.keys(obj).every(k => keys.includes(k) || optional.includes(k))
  && keys.every(k => Object.hasOwn(obj, k));
const shortText = (v, max) => typeof v === 'string' && v.length >= 1 && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);

export function checkUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new RefLoadError('host'); }
  if (url.protocol !== 'https:' || !ALLOWED_HOSTS.includes(url.hostname) || url.username || url.password
      || (url.port && url.port !== '443')) throw new RefLoadError('host');
  return url.href;
}

export function validateManifest(raw) {
  const m = raw;
  if (!exactKeys(m, ['version', 'source', 'license', 'checkedOn', 'rows', 'columns', 'files'])) throw new RefLoadError('manifest');
  if (m.version !== 1 || m.source !== SOURCE || !shortText(m.license, 300)
      || typeof m.checkedOn !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(m.checkedOn)) throw new RefLoadError('manifest');
  if (!exactKeys(m.rows, ['min', 'max']) || !Number.isSafeInteger(m.rows.min) || !Number.isSafeInteger(m.rows.max)
      || m.rows.min < 1 || m.rows.max < m.rows.min || m.rows.max > 500_000) throw new RefLoadError('manifest');
  if (!exactKeys(m.columns, COLUMN_KEYS) || !COLUMN_KEYS.every(k => shortText(m.columns[k], 60))) throw new RefLoadError('manifest');
  if (!Array.isArray(m.files) || m.files.length < 1 || m.files.length > 4) throw new RefLoadError('manifest');
  const ids = new Set();
  const files = m.files.map(f => {
    if (!exactKeys(f, ['id', 'label', 'page', 'url', 'sha256', 'format', 'encoding', 'kinds'])) throw new RefLoadError('manifest');
    if (typeof f.id !== 'string' || !/^[a-z][a-z0-9_]{0,19}$/.test(f.id) || ids.has(f.id)) throw new RefLoadError('manifest');
    ids.add(f.id);
    if (!shortText(f.label, 100) || f.format !== 'csv' || !['auto', 'utf-8', 'euc-kr'].includes(f.encoding)) throw new RefLoadError('manifest');
    if (typeof f.page !== 'string') throw new RefLoadError('manifest');
    checkUrl(f.page);
    if (typeof f.url !== 'string' || (f.url !== '' && f.url.length > 500)) throw new RefLoadError('manifest');
    if (f.url !== '') checkUrl(f.url);
    if (typeof f.sha256 !== 'string' || !(f.sha256 === '' || /^[a-f0-9]{64}$/.test(f.sha256))) throw new RefLoadError('manifest');
    if (!Array.isArray(f.kinds) || !f.kinds.length || f.kinds.length > 4 || !f.kinds.every(k => shortText(k, 20))) throw new RefLoadError('manifest');
    if (f.kinds.some(k => /가공/.test(k))) throw new RefLoadError('manifest'); // 범위: 음식·원재료성만(사용자 결정 2-가)
    return { ...f };
  });
  return { source: m.source, license: m.license, checkedOn: m.checkedOn, rows: { ...m.rows }, columns: { ...m.columns }, files };
}

export function loadManifest(root = process.cwd()) {
  let raw;
  try { raw = JSON.parse(readFileSync(join(root, MANIFEST_PATH), 'utf8')); } catch { throw new RefLoadError('manifest'); }
  return validateManifest(raw);
}

// --- 내려받기 ------------------------------------------------------------------
export async function download(url, { fetchImpl = globalThis.fetch, maxBytes = MAX_FILE_BYTES, timeoutMs = 120_000 } = {}) {
  let current = checkUrl(url);
  for (let hop = 0; hop <= 3; hop++) {
    let response;
    try {
      response = await fetchImpl(current, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs),
        headers: { Accept: 'text/csv,application/octet-stream,*/*' } });
    } catch { throw new RefLoadError('download'); }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      try { await response.body?.cancel(); } catch { /* 무시 */ }
      if (!location || hop === 3) throw new RefLoadError('redirect');
      let next;
      try { next = new URL(location, current).href; } catch { throw new RefLoadError('redirect'); }
      try { current = checkUrl(next); } catch { throw new RefLoadError('redirect'); }
      continue;
    }
    if (response.status !== 200 || !response.body) throw new RefLoadError('download', { status: response.status });
    const declared = Number(response.headers.get('content-length'));
    if (Number.isFinite(declared) && declared > maxBytes) throw new RefLoadError('too-large');
    const chunks = [];
    let size = 0;
    const reader = response.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) { await reader.cancel(); throw new RefLoadError('too-large'); }
        chunks.push(value);
      }
    } catch (error) {
      if (error instanceof RefLoadError) throw error;
      throw new RefLoadError('download');
    }
    const bytes = Buffer.concat(chunks);
    const type = (response.headers.get('content-type') ?? '').toLowerCase();
    const head = bytes.subarray(0, 512).toString('latin1').replace(/^﻿|^\xEF\xBB\xBF/, '').trimStart().toLowerCase();
    if (type.includes('text/html') || head.startsWith('<!doctype') || head.startsWith('<html')) throw new RefLoadError('html-page');
    return bytes;
  }
  throw new RefLoadError('redirect');
}

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// --- 해석 ----------------------------------------------------------------------
export function decodeBytes(bytes, encoding = 'auto') {
  const buf = Buffer.from(bytes);
  try {
    if (encoding === 'utf-8' || (encoding === 'auto' && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf)) {
      return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^﻿/, '');
    }
    if (encoding === 'auto') {
      try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { /* 아래 euc-kr */ }
    }
    return new TextDecoder('euc-kr', { fatal: true }).decode(buf);
  } catch { throw new RefLoadError('encoding'); }
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 2; continue; }
        quoted = false; i++; continue;
      }
      field += ch; i++; continue;
    }
    if (ch === '"') {
      if (field !== '') throw new RefLoadError('csv');
      quoted = true; i++; continue;
    }
    if (ch === ',') { row.push(field); field = ''; i++; continue; }
    if (ch === '\r' || ch === '\n') {
      row.push(field); field = '';
      if (!(row.length === 1 && row[0] === '')) rows.push(row);
      row = [];
      i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      continue;
    }
    field += ch; i++;
  }
  if (quoted) throw new RefLoadError('csv');
  row.push(field);
  if (!(row.length === 1 && row[0] === '')) rows.push(row);
  return rows;
}

const squash = v => String(v).replace(/^﻿/, '').replace(/\s+/g, '').toLowerCase();

// 이름 정돈: 유니코드 NFC, 제어 문자·연속 공백을 한 칸으로, 앞뒤 공백 제거. 뜻을 바꾸는 고침(밑줄 앞 자르기 등)은 하지 않는다.
export function tidyName(value) {
  return String(value ?? '').normalize('NFC').replace(/[\u0000-\u001f\u007f\s]+/g, ' ').trim();
}

// "100g"·"100 g"·"100mL"·"1,000" → 숫자. 빈 값·"-" → null. "tr"(미량) → 0. 그 밖 → NaN.
export function parseAmount(value) {
  const s = String(value ?? '').trim().replace(/,/g, '');
  if (s === '' || s === '-' || /^n\/?a$/i.test(s)) return null;
  if (/^tr\.?$/i.test(s)) return 0;
  const m = s.match(/^(\d+(?:\.\d+)?)\s*(g|ml|㎖|㎎|mg)?$/i);
  if (!m) return Number.NaN;
  return Number(m[1]);
}

const inRange = (v, lo, hi, loExclusive = false) => Number.isFinite(v) && (loExclusive ? v > lo : v >= lo) && v <= hi;
const SAFE_LABEL = /^[가-힣A-Za-z0-9 ()·_.\-]{1,20}$/;

// 한 파일의 CSV 글자 → 넣을 줄. 표 제약과 같은 검사를 하고 어긋난 줄은 고치지 않고 빼고 센다.
export function extractRows(text, manifest, file) {
  const table = parseCsv(text);
  if (!table.length) throw new RefLoadError('header', { header: [] });
  const header = table[0].map(h => String(h).replace(/^﻿/, '').trim());
  const index = {};
  for (const key of COLUMN_KEYS) {
    const want = squash(manifest.columns[key]);
    index[key] = header.findIndex(h => squash(h) === want);
  }
  const missing = REQUIRED_COLUMNS.filter(k => index[k] < 0);
  if (missing.length) throw new RefLoadError('header', { header: header.slice(0, 80).map(h => h.slice(0, 40)), missing: missing.map(k => manifest.columns[k]) });
  const kinds = new Map();
  const excluded = {};
  const out = [];
  const drop = reason => { excluded[reason] = (excluded[reason] ?? 0) + 1; };
  let servingBlank = 0;
  let macroBlank = 0;
  const allowKinds = new Set(file.kinds.map(squash));
  for (const cells of table.slice(1)) {
    const cell = key => (index[key] >= 0 ? cells[index[key]] ?? '' : '');
    const kind = tidyName(cell('kind'));
    const kindLabel = SAFE_LABEL.test(kind) ? kind : '(기타)';
    kinds.set(kindLabel, (kinds.get(kindLabel) ?? 0) + 1);
    if (!allowKinds.has(squash(kind))) { drop('범위 밖 구분'); continue; }
    const code = String(cell('code')).trim();
    if (!/^[A-Za-z0-9_-]{1,30}$/.test(code)) { drop('코드 형식'); continue; }
    const name = tidyName(cell('name'));
    if (name.length < 1 || name.length > 40) { drop('이름 길이'); continue; }
    const base = parseAmount(cell('base'));
    if (!inRange(base, 0, 1000, true)) { drop('기준량'); continue; }
    const kcal = parseAmount(cell('kcal'));
    if (!inRange(kcal, 0, 1000)) { drop('kcal'); continue; }
    const macros = [];
    let bad = false;
    for (const key of ['carb', 'protein', 'fat']) {
      let v = parseAmount(cell(key));
      if (v === null) { v = 0; macroBlank++; }
      if (!inRange(v, 0, 1000)) { bad = true; break; }
      macros.push(v);
    }
    if (bad) { drop('탄단지'); continue; }
    let serving = index.serving >= 0 ? parseAmount(cell('serving')) : null;
    if (serving !== null && !inRange(serving, 0, 3000, true)) serving = null;
    if (serving === null) servingBlank++;
    out.push({ code, name, base_g: base, serving_g: serving, kcal, carb_g: macros[0], protein_g: macros[1], fat_g: macros[2] });
  }
  return { rows: out, read: table.length - 1, kinds, excluded, servingBlank, macroBlank };
}

// 여러 파일 줄 합치기. 같은 코드는 처음 것만 남기고 센다(한 묶음 안 같은 코드는 on conflict가 거절하므로).
export function combine(parts) {
  const seen = new Set();
  const rows = [];
  let duplicates = 0;
  for (const part of parts) for (const row of part.rows) {
    if (seen.has(row.code)) { duplicates++; continue; }
    seen.add(row.code);
    rows.push(row);
  }
  return { rows, duplicates };
}

// --- SQL 틀(고정) --------------------------------------------------------------
const RECORD = 's(code text, name text, base_g numeric, serving_g numeric, kcal numeric, carb_g numeric, protein_g numeric, fat_g numeric)';

export function dollarTag(text, random = () => randomBytes(8).toString('hex')) {
  for (let i = 0; i < 20; i++) {
    const tag = `$fr_${random()}$`;
    if (/^\$fr_[a-f0-9]{16}\$$/.test(tag) && !text.includes(tag)) return tag;
  }
  throw new Error('No free dollar tag');
}

export function batches(rows, { maxRows = BATCH_ROWS, maxBytes = BATCH_BYTES } = {}) {
  const out = [];
  let cur = [];
  let size = 2;
  for (const row of rows) {
    const len = Buffer.byteLength(JSON.stringify(row), 'utf8') + 1;
    if (cur.length && (cur.length >= maxRows || size + len > maxBytes)) { out.push(cur); cur = []; size = 2; }
    cur.push(row); size += len;
  }
  if (cur.length) out.push(cur);
  return out;
}

const dataLiteral = (rows, random) => {
  const json = JSON.stringify(rows);
  const tag = dollarTag(json, random);
  return `${tag}${json}${tag}::jsonb`;
};

export function writeSql(rows, { finish = 'commit', random } = {}) {
  if (!['commit', 'rollback'].includes(finish)) throw new Error('Invalid finish');
  return 'begin;\n'
    + "set local lock_timeout = '5s';\nset local statement_timeout = '60s';\n"
    + `insert into ${TARGET_TABLE} as t (code, name, base_g, serving_g, kcal, carb_g, protein_g, fat_g, source, updated_at)\n`
    + `select s.code, s.name, s.base_g, s.serving_g, s.kcal, s.carb_g, s.protein_g, s.fat_g, '${SOURCE}', now()\n`
    + `from jsonb_to_recordset(${dataLiteral(rows, random)}) as ${RECORD}\n`
    + 'on conflict (code) do update set name = excluded.name, base_g = excluded.base_g, serving_g = excluded.serving_g, '
    + 'kcal = excluded.kcal, carb_g = excluded.carb_g, protein_g = excluded.protein_g, fat_g = excluded.fat_g, '
    + 'source = excluded.source, updated_at = excluded.updated_at\n'
    + 'where (t.name, t.base_g, t.serving_g, t.kcal, t.carb_g, t.protein_g, t.fat_g, t.source) is distinct from '
    + '(excluded.name, excluded.base_g, excluded.serving_g, excluded.kcal, excluded.carb_g, excluded.protein_g, excluded.fat_g, excluded.source);\n'
    + `${finish};\n`;
}

export function verifySql(rows, { random } = {}) {
  return `select count(*)::int as n from jsonb_to_recordset(${dataLiteral(rows, random)}) as ${RECORD}\n`
    + `join ${TARGET_TABLE} t on t.code = s.code and t.name = s.name and t.base_g = s.base_g`
    + ' and t.serving_g is not distinct from s.serving_g and t.kcal = s.kcal and t.carb_g = s.carb_g'
    + ` and t.protein_g = s.protein_g and t.fat_g = s.fat_g and t.source = '${SOURCE}';`;
}

export const EXISTS_SQL = `select to_regclass('${TARGET_TABLE}') is not null as table_exists;`;
// 빈 표 migration(20261212160000_food_ref)의 사후 확인과 같은 조건. 모두 true여야 한다.
export const PRECHECK_SQL = 'select\n'
  + ` (select relrowsecurity from pg_class where oid = '${TARGET_TABLE}'::regclass) as rls_on,\n`
  + ` (select count(*) from pg_policy where polrelid = '${TARGET_TABLE}'::regclass) = 1 as one_policy,\n`
  + ` not exists (select 1 from pg_policy where polrelid = '${TARGET_TABLE}'::regclass and (polcmd <> 'r' or polroles <> array[to_regrole('authenticated')::oid])) as policy_read_only,\n`
  + ` not has_table_privilege('anon', '${TARGET_TABLE}', 'select,insert,update,delete,truncate,references,trigger') and not has_any_column_privilege('anon', '${TARGET_TABLE}', 'select,insert,update,references') as anon_none,\n`
  + ` not has_table_privilege('service_role', '${TARGET_TABLE}', 'select,insert,update,delete,truncate,references,trigger') and not has_any_column_privilege('service_role', '${TARGET_TABLE}', 'select,insert,update,references') as service_role_none,\n`
  + ` has_table_privilege('authenticated', '${TARGET_TABLE}', 'select') and not has_table_privilege('authenticated', '${TARGET_TABLE}', 'insert,update,delete,truncate,references,trigger') and not has_any_column_privilege('authenticated', '${TARGET_TABLE}', 'insert,update,references') as authenticated_select_only;`;
export const PRECHECK_KEYS = ['rls_on', 'one_policy', 'policy_read_only', 'anon_none', 'service_role_none', 'authenticated_select_only'];
export const COUNT_SQL = `select count(*)::int as total, (count(*) filter (where source = '${SOURCE}'))::int as mfds from ${TARGET_TABLE};`;

// --- plan ----------------------------------------------------------------------
// 자료 목록 파일을 읽고 파일을 받아 지문·칸·줄 수를 검사한다. DB 요청 없음.
export async function makeRefPlan({ mode, root = process.cwd(), manifest = null, fetchImpl } = {}) {
  if (!REF_MODES.includes(mode)) throw new Error('Invalid ref mode');
  const m = manifest ?? loadManifest(root);
  const plan = { mode, status: 'ready', manifest: m, files: [], rows: [], duplicates: 0, failure: null };
  if (m.files.some(f => f.url === '')) {
    plan.status = 'needs-url';
    plan.failure = new RefLoadError('needs-url', { files: m.files.filter(f => f.url === '').map(f => f.id) });
    return plan;
  }
  const parts = [];
  for (const file of m.files) {
    const bytes = await download(file.url, { fetchImpl });
    const hash = sha256(bytes);
    const info = { id: file.id, label: file.label, bytes: bytes.length, sha256: hash, expected: file.sha256 };
    plan.files.push(info);
    if (file.sha256 !== '' && file.sha256 !== hash) {
      plan.status = 'hash-mismatch';
      plan.failure = new RefLoadError('hash-mismatch', { file: file.id });
      return plan;
    }
    let part;
    try {
      part = extractRows(decodeBytes(bytes, file.encoding), m, file);
    } catch (error) {
      plan.status = 'failed';
      plan.failure = error instanceof RefLoadError ? error : new RefLoadError('csv');
      if (plan.failure.reason === 'header') plan.failure.detail = { ...plan.failure.detail, file: file.id };
      return plan;
    }
    Object.assign(info, { read: part.read, kept: part.rows.length, kinds: part.kinds, excluded: part.excluded,
      servingBlank: part.servingBlank, macroBlank: part.macroBlank });
    parts.push(part);
  }
  const { rows, duplicates } = combine(parts);
  plan.rows = rows;
  plan.duplicates = duplicates;
  plan.dataHash = sha256(Buffer.from(JSON.stringify(rows)));
  if (m.files.some(f => f.sha256 === '')) {
    plan.status = 'needs-hash';
    plan.failure = new RefLoadError('needs-hash');
    return plan;
  }
  if (rows.length < m.rows.min || rows.length > m.rows.max) {
    plan.status = 'failed';
    plan.failure = new RefLoadError('row-range');
  }
  return plan;
}

const esc = v => String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[|`<>*_\\[\]]/g, ch => `\\${ch}`);

export function refPlanSummary(plan) {
  const m = plan.manifest;
  let s = `## 음식 영양 참고 표 넣기: ${plan.mode}\n\n`
    + `대상 표: \`${TARGET_TABLE}\`(고정) · 출처 값: \`${SOURCE}\` · 기대 줄 수: ${m.rows.min}~${m.rows.max}\n\n`
    + '권한·정책·표 모양 변경 없음. 자료 값과 SQL 본문은 summary에 쓰지 않습니다(개수·지문만).\n\n';
  if (plan.files.length) {
    s += '| 파일 | 크기(바이트) | 받은 SHA-256 | 자료 목록 지문 | 읽은 줄 | 넣을 줄 | 1인분 빈 값 | 탄단지 빈 값→0 |\n| --- | --- | --- | --- | --- | --- | --- | --- |\n';
    for (const f of plan.files) {
      s += `| ${f.id} | ${f.bytes} | \`${f.sha256}\` | ${f.expected ? (f.expected === f.sha256 ? '같음' : '**다름**') : '(비어 있음)'} | ${f.read ?? '-'} | ${f.kept ?? '-'} | ${f.servingBlank ?? '-'} | ${f.macroBlank ?? '-'} |\n`;
    }
    for (const f of plan.files) {
      if (f.kinds) s += `\n${f.id} 구분별 줄 수: ${[...f.kinds].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${esc(k)} ${n}`).join(' · ') || '없음'}\n`;
      if (f.excluded && Object.keys(f.excluded).length) s += `\n${f.id} 뺀 줄(이유별): ${Object.entries(f.excluded).map(([k, n]) => `${esc(k)} ${n}`).join(' · ')}\n`;
    }
    s += `\n합친 줄: ${plan.rows.length} · 같은 코드로 뺀 줄: ${plan.duplicates}`
      + (plan.dataHash ? ` · 변환 결과 지문: \`${plan.dataHash.slice(0, 16)}\`` : '') + '\n';
  }
  if (plan.failure) {
    s += `\n### 멈춤\n\n사유: ${REF_REASONS[plan.failure.reason]}\n`;
    const d = plan.failure.detail;
    if (d?.files) s += `\n주소가 빈 파일: ${d.files.join(', ')}\n`;
    if (d?.file) s += `\n파일: ${d.file}\n`;
    if (d?.status) s += `\nHTTP ${Number(d.status) || '?'}\n`;
    if (d?.missing) s += `\n없는 칸: ${d.missing.map(esc).join(', ')}\n\n받은 머리줄: ${d.header.map(esc).join(', ')}\n`;
    s += '\nDB 요청은 보내지 않았습니다.\n';
  } else {
    s += `\n### 승인 뒤 순서\n\n다시 받아 지문 확인 → 사전 확인(읽기 전용: 표 있음·RLS·정책 1개 읽기만·anon/service_role 권한 없음·authenticated select만) → 줄 수 → 첫 묶음 시험 적용 후 취소·줄 수 그대로 확인`
      + (plan.mode === 'ref-load'
        ? ` → ${batches(plan.rows).length}묶음 넣기(묶음마다 begin…commit, 같은 코드는 새 값으로 덮어씀) → 묶음마다 값 확인 → 사후 확인. 하나라도 실패하면 멈추고 자동으로 되돌리지 않습니다.\n`
        : '. 실제 넣기 없음.\n')
      + `\n되돌리기 파일(자동 실행 안 함, SQL Editor 전용): \`${ROLLBACK_PATH}\`\n`;
  }
  return s;
}

// --- run -----------------------------------------------------------------------
function readBooleans(rows, keys) {
  if (!Array.isArray(rows) || rows.length !== 1 || !plainObject(rows[0])
      || Object.keys(rows[0]).length !== keys.length || !keys.every(k => typeof rows[0][k] === 'boolean')) throw new RefLoadError('precheck');
  return keys.filter(k => rows[0][k] !== true);
}
function readCount(rows, keys) {
  if (!Array.isArray(rows) || rows.length !== 1 || !plainObject(rows[0]) || Object.keys(rows[0]).length !== keys.length) throw new RefLoadError('count');
  const out = {};
  for (const k of keys) {
    const v = rows[0][k];
    if (!Number.isSafeInteger(v) || v < 0) throw new RefLoadError('count');
    out[k] = v;
  }
  return out;
}

export async function runRefPlan(plan, query, { reloadPlan } = {}) {
  const lines = [`## 음식 영양 참고 표 넣기 실행: ${plan.mode}\n`];
  let phase = '다시 받기·지문 확인';
  let writes = '쓰기 요청 전송: 아니오';
  const steps = [];
  const fail = (error) => {
    const reason = error instanceof RefLoadError ? REF_REASONS[error.reason]
      : error instanceof DbQueryError ? queryErrorSummary(error) : '내부 검증 실패';
    lines.push(steps.map(x => `- ${x}`).join('\n'), `\n### 멈춤: ${phase}\n\n사유: ${reason}\n\n${writes}. 자동으로 되돌리지 않습니다. 되돌리기는 \`${ROLLBACK_PATH}\`(SQL Editor 전용).\n`);
    return { ok: false, summary: lines.join('\n'), report: { phase, error: reason, writes } };
  };
  try {
    if (plan.status !== 'ready') throw plan.failure ?? new RefLoadError('manifest');
    if (reloadPlan) {
      const again = await reloadPlan();
      if (again.status !== 'ready') throw again.failure ?? new RefLoadError('plan-changed');
      if (again.dataHash !== plan.dataHash || again.rows.length !== plan.rows.length) throw new RefLoadError('plan-changed');
    }
    steps.push(`지문 확인: ${plan.files.map(f => `${f.id} \`${f.sha256.slice(0, 16)}\``).join(' · ')} · 넣을 줄 ${plan.rows.length}`);
    phase = '사전 확인(읽기 전용)';
    const exists = await query(EXISTS_SQL, { readOnly: true });
    if (readBooleans(exists, ['table_exists']).length) throw new RefLoadError('precheck');
    const bad = readBooleans(await query(PRECHECK_SQL, { readOnly: true }), PRECHECK_KEYS);
    if (bad.length) { steps.push(`사전 확인 아니오: ${bad.join(', ')}`); throw new RefLoadError('precheck'); }
    steps.push('사전 확인: 표 있음·RLS 켜짐·정책 1개 읽기만·anon/service_role 권한 없음·authenticated select만 — 모두 예');
    phase = '줄 수(전)';
    const before = readCount(await query(COUNT_SQL, { readOnly: true }), ['total', 'mfds']);
    steps.push(`넣기 전 줄 수: 전체 ${before.total} · ${SOURCE} ${before.mfds}`);
    const groups = batches(plan.rows);
    phase = '시험 적용(첫 묶음, 취소)';
    writes = '시험 쓰기 요청 전송: 예(취소)';
    const trial = await query(writeSql(groups[0], { finish: 'rollback' }));
    if (!Array.isArray(trial) || trial.length !== 0) throw new RefLoadError('write-response');
    const afterTrial = readCount(await query(COUNT_SQL, { readOnly: true }), ['total', 'mfds']);
    if (afterTrial.total !== before.total || afterTrial.mfds !== before.mfds) throw new RefLoadError('trial-left-rows');
    steps.push(`시험 적용: 첫 묶음 ${groups[0].length}줄 넣은 뒤 취소 · 줄 수 그대로`);
    if (plan.mode === 'ref-check') {
      lines.push(steps.map(x => `- ${x}`).join('\n'), `\n### 결과: 시험 적용까지 통과(실제 넣기 없음)\n\n다음: mode \`ref-load\`로 ${groups.length}묶음 넣기.\n`);
      return { ok: true, summary: lines.join('\n'), report: { phase: '끝', reason: `시험 적용 통과 · 넣을 줄 ${plan.rows.length} · ${groups.length}묶음`, writes } };
    }
    writes = '실제 쓰기 요청 전송: 예';
    for (let i = 0; i < groups.length; i++) {
      phase = `넣기 ${i + 1}/${groups.length}묶음`;
      const res = await query(writeSql(groups[i]));
      if (!Array.isArray(res) || res.length !== 0) throw new RefLoadError('write-response');
      phase = `값 확인 ${i + 1}/${groups.length}묶음`;
      const { n } = readCount(await query(verifySql(groups[i]), { readOnly: true }), ['n']);
      if (n !== groups[i].length) throw new RefLoadError('verify');
    }
    steps.push(`넣기: ${groups.length}묶음 모두 commit · 묶음마다 값 확인 통과`);
    phase = '사후 확인(읽기 전용)';
    const badAfter = readBooleans(await query(PRECHECK_SQL, { readOnly: true }), PRECHECK_KEYS);
    if (badAfter.length) { steps.push(`사후 확인 아니오: ${badAfter.join(', ')}`); throw new RefLoadError('precheck'); }
    const after = readCount(await query(COUNT_SQL, { readOnly: true }), ['total', 'mfds']);
    if (after.mfds < plan.rows.length) throw new RefLoadError('verify');
    steps.push(`넣은 뒤 줄 수: 전체 ${after.total}(새로 ${after.total - before.total}) · ${SOURCE} ${after.mfds} · 권한 조건 그대로`);
    lines.push(steps.map(x => `- ${x}`).join('\n'), `\n### 결과: 넣기 끝\n\n되돌리기(자동 실행 안 함): \`${ROLLBACK_PATH}\`를 SQL Editor 새 창에서.\n`);
    return { ok: true, summary: lines.join('\n'), report: { phase: '끝', reason: `넣은 줄 ${plan.rows.length} · 새로 ${after.total - before.total} · 전체 ${after.total}`, writes } };
  } catch (error) {
    return fail(error);
  }
}

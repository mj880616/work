// FOODLOAD(요청 #4424, 설계 docs/design/food-ref-load.md 4절): 음식 영양 참고 표 넣기 모드 시험. 자료는 모두 가짜 몇 줄이다.
// 지키는 것: 지문 다르면 멈춤 · 허용 밖 호스트 · 줄 수 범위 밖 · 제약 위반 줄 빼기 · 대상 표 바꾸기 시도 거절 ·
// 달러 꼬리표 충돌 피하기 · 묶음 멱등(두 번 넣어도 같은 결과) · 사전 확인 실패면 쓰기 없음 · summary에 자료 값 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  validateManifest, loadManifest, extractRows, decodeBytes, parseCsv, parseAmount, tidyName, combine,
  makeRefPlan, refPlanSummary, runRefPlan, writeSql, verifySql, batches, dollarTag, download,
  TARGET_TABLE, PRECHECK_KEYS, REF_REASONS, RefLoadError,
} from '../../scripts/ops/food-ref-load.mjs';
import { checkRefInputs } from '../../scripts/ops/db-workflow.mjs';

const root = new URL('../../', import.meta.url).pathname;
const sha = b => createHash('sha256').update(b).digest('hex');

const HEADER = '식품코드,식품명,데이터구분명,영양성분함량 기준량,에너지(kcal),탄수화물(g),단백질(g),지방(g),1인(회)분량 참고량,식품중량';
const FOOD_CSV = '﻿' + [HEADER,
  'D101-1,가짜찌개,음식,100g,50,3.5,4,2,300g,900g',
  'D101-2,"가짜  볶음, 매운맛",음식,100 g,"1,000",tr,-,1,,',
  'D101-3,가짜과자,가공식품,100g,500,60,5,25,30g,',
  'bad code!,가짜국,음식,100g,40,1,1,1,250g,',
  'D101-4,' + '가'.repeat(41) + ',음식,100g,40,1,1,1,250g,',
  'D101-5,가짜죽,음식,100g,1200,1,1,1,250g,',
  'D101-6,가짜탕,음식,abc,40,1,1,1,250g,',
  'D101-7,가짜면,음식,100g,40,1,1,1,5000g,',
].join('\r\n') + '\r\n';
const RAW_CSV = [HEADER, 'R1,가짜쌀,원재료성,100g,350,77,7,1,,', 'D101-1,가짜찌개 중복,원재료성,100g,10,1,1,1,,'].join('\n');

function manifestWith(files, rows = { min: 1, max: 100 }) {
  return validateManifest({
    version: 1, source: 'mfds', license: '가짜 이용허락', checkedOn: '2026-12-14', rows,
    columns: { code: '식품코드', name: '식품명', base: '영양성분함량 기준량', serving: '1인(회)분량 참고량', kcal: '에너지(kcal)',
      carb: '탄수화물(g)', protein: '단백질(g)', fat: '지방(g)', kind: '데이터구분명' },
    files: files.map(f => ({ label: '가짜 자료', page: 'https://www.data.go.kr/data/1/standard.do', format: 'csv', encoding: 'auto', kinds: ['음식'], ...f })),
  });
}
function fakeFetch(map, calls = []) {
  return async (url, init) => {
    calls.push(url);
    assert.equal(init.redirect, 'manual');
    const r = map[url];
    if (!r) return new Response('no', { status: 404 });
    if (r.redirect) return new Response(null, { status: 302, headers: { location: r.redirect } });
    return new Response(r.body, { status: 200, headers: { 'content-type': r.type ?? 'text/csv' } });
  };
}
const U1 = 'https://www.data.go.kr/file/food.csv';
const U2 = 'https://www.data.go.kr/file/raw.csv';

test('저장소 자료 목록 파일: 모양 통과, 원본 자료·변환 결과는 저장소에 없음', () => {
  const m = loadManifest(root);
  assert.equal(m.source, 'mfds');
  assert.deepEqual(m.files.map(f => f.id), ['food', 'raw']);
  for (const f of m.files) assert.ok(!f.kinds.some(k => k.includes('가공')));
  const text = readFileSync(new URL('../../supabase/ref-data/food-ref.manifest.json', import.meta.url), 'utf8');
  assert.ok(text.length < 4000, '자료 목록 파일에 자료가 들어 있으면 안 됨');
});

test('자료 목록 파일: 대상 표 바꾸기·허용 밖 호스트·http·가공식품·출처 값 바꾸기 거절', () => {
  const ok = { id: 'food', url: U1, sha256: '' };
  assert.doesNotThrow(() => manifestWith([ok]));
  const base = JSON.parse(readFileSync(new URL('../../supabase/ref-data/food-ref.manifest.json', import.meta.url), 'utf8'));
  for (const bad of [
    { ...base, table: 'public.app_notes' },
    { ...base, target: 'app_notes' },
    { ...base, source: 'other' },
    { ...base, files: [{ ...base.files[0], url: 'https://evil.example.com/a.csv' }] },
    { ...base, files: [{ ...base.files[0], url: 'http://www.data.go.kr/a.csv' }] },
    { ...base, files: [{ ...base.files[0], url: 'https://user:pw@www.data.go.kr/a.csv' }] },
    { ...base, files: [{ ...base.files[0], kinds: ['가공식품'] }] },
    { ...base, files: [{ ...base.files[0], sha256: 'abc' }] },
    { ...base, files: [{ ...base.files[0], table: 'x' }] },
    { ...base, columns: { ...base.columns, extra: 'x' } },
  ]) assert.throws(() => validateManifest(bad), RefLoadError);
});

test('해석: 범위 거르기·열 대응·이름 정돈·단위 숫자·제약 위반 줄은 고치지 않고 빼고 셈', () => {
  const m = manifestWith([{ id: 'food', url: U1, sha256: '' }]);
  const part = extractRows(decodeBytes(Buffer.from(FOOD_CSV)), m, m.files[0]);
  assert.equal(part.read, 8);
  assert.deepEqual(part.rows, [
    { code: 'D101-1', name: '가짜찌개', base_g: 100, serving_g: 300, kcal: 50, carb_g: 3.5, protein_g: 4, fat_g: 2 },
    { code: 'D101-2', name: '가짜 볶음, 매운맛', base_g: 100, serving_g: null, kcal: 1000, carb_g: 0, protein_g: 0, fat_g: 1 },
    { code: 'D101-7', name: '가짜면', base_g: 100, serving_g: null, kcal: 40, carb_g: 1, protein_g: 1, fat_g: 1 },
  ]);
  assert.deepEqual(part.excluded, { '범위 밖 구분': 1, '코드 형식': 1, '이름 길이': 1, 'kcal': 1, '기준량': 1 });
  assert.equal(part.kinds.get('가공식품'), 1);
  assert.equal(parseAmount('1,000'), 1000);
  assert.ok(Number.isNaN(parseAmount('약 3')));
  assert.equal(tidyName(' a\tb\u0001c '), 'a b c');
  assert.deepEqual(parseCsv('a,"b""c"\n1,2'), [['a', 'b"c'], ['1', '2']]);
  assert.throws(() => parseCsv('a,"b'), RefLoadError);
});

test('해석: EUC-KR 파일도 읽고, 필요한 칸이 없으면 머리줄을 보여 주며 멈춤', () => {
  const euc = Buffer.from('bdc4c7b0c4dab5e52cbdc4c7b0b8ed2cb5a5c0ccc5cdb1b8bad0b8ed2cbfb5bee7bcbabad0c7d4b7ae20b1e2c1d8b7ae2cbfa1b3cac1f6286b63616c292cc5babcf6c8adb9b02867292cb4dcb9e9c1fa2867292cc1f6b9e62867292c31c0ce28c8b829bad0b7ae20c2fcb0edb7ae0a44312cb1e8c4a1c2eeb0b32cc0bdbdc42c313030672c35302c332c342c322c333030670a', 'hex');
  const m = manifestWith([{ id: 'food', url: U1, sha256: '', encoding: 'auto' }]);
  const part = extractRows(decodeBytes(euc, 'auto'), m, m.files[0]);
  assert.equal(part.rows.length, 1);
  assert.equal(part.rows[0].code, 'D1');
  assert.equal(part.rows[0].serving_g, 300);
  assert.throws(() => extractRows('식품코드,식품명\nD1,가짜', m, m.files[0]), e => e.reason === 'header' && e.detail.missing.length > 0);
});

test('plan: 주소 자리표시면 받지 않고 멈춤, 지문이 비면 잰 값을 보여 주고 멈춤', async () => {
  const calls = [];
  const empty = await makeRefPlan({ mode: 'ref-check', manifest: manifestWith([{ id: 'food', url: '', sha256: '' }]), fetchImpl: fakeFetch({}, calls) });
  assert.equal(empty.status, 'needs-url');
  assert.equal(calls.length, 0);
  assert.match(refPlanSummary(empty), /DB 요청은 보내지 않았습니다/);

  const m = manifestWith([{ id: 'food', url: U1, sha256: '' }]);
  const plan = await makeRefPlan({ mode: 'ref-check', manifest: m, fetchImpl: fakeFetch({ [U1]: { body: FOOD_CSV } }) });
  assert.equal(plan.status, 'needs-hash');
  const summary = refPlanSummary(plan);
  assert.ok(summary.includes(sha(Buffer.from(FOOD_CSV))));
  assert.doesNotMatch(summary, /가짜찌개|가짜면|매운맛/); // 자료 값은 summary에 없음
});

test('plan: 지문 다르면·웹 페이지가 오면·허용 밖으로 넘기면·줄 수 범위 밖이면 멈춤', async () => {
  const good = sha(Buffer.from(FOOD_CSV));
  const wrong = await makeRefPlan({ mode: 'ref-load', manifest: manifestWith([{ id: 'food', url: U1, sha256: '0'.repeat(64) }]),
    fetchImpl: fakeFetch({ [U1]: { body: FOOD_CSV } }) });
  assert.equal(wrong.status, 'hash-mismatch');
  assert.equal(wrong.rows.length, 0);
  await assert.rejects(makeRefPlan({ mode: 'ref-load', manifest: manifestWith([{ id: 'food', url: U1, sha256: good }]),
    fetchImpl: fakeFetch({ [U1]: { body: '<!DOCTYPE html><html>로그인</html>', type: 'text/html' } }) }), e => e.reason === 'html-page');
  await assert.rejects(makeRefPlan({ mode: 'ref-load', manifest: manifestWith([{ id: 'food', url: U1, sha256: good }]),
    fetchImpl: fakeFetch({ [U1]: { redirect: 'https://evil.example.com/x.csv' } }) }), e => e.reason === 'redirect');
  const viaRedirect = await download(U1, { fetchImpl: fakeFetch({ [U1]: { redirect: '/file/real.csv' }, 'https://www.data.go.kr/file/real.csv': { body: 'a' } }) });
  assert.equal(viaRedirect.toString(), 'a');
  const range = await makeRefPlan({ mode: 'ref-load', manifest: manifestWith([{ id: 'food', url: U1, sha256: good }], { min: 10, max: 100 }),
    fetchImpl: fakeFetch({ [U1]: { body: FOOD_CSV } }) });
  assert.equal(range.status, 'failed');
  assert.equal(range.failure.reason, 'row-range');
});

test('plan: 두 파일 합치기, 같은 코드는 처음 것만', async () => {
  const m = manifestWith([{ id: 'food', url: U1, sha256: sha(Buffer.from(FOOD_CSV)) },
    { id: 'raw', url: U2, sha256: sha(Buffer.from(RAW_CSV)), kinds: ['원재료성'] }]);
  const plan = await makeRefPlan({ mode: 'ref-load', manifest: m, fetchImpl: fakeFetch({ [U1]: { body: FOOD_CSV }, [U2]: { body: RAW_CSV } }) });
  assert.equal(plan.status, 'ready');
  assert.deepEqual(plan.rows.map(r => r.code), ['D101-1', 'D101-2', 'D101-7', 'R1']);
  assert.equal(plan.duplicates, 1);
  assert.equal(combine([{ rows: [{ code: 'a' }] }, { rows: [{ code: 'a' }] }]).duplicates, 1);
});

// 달러 따옴표 바깥(고정 틀)만 남긴다.
const outsideData = sql => sql.replace(/(\$fr_[a-f0-9]{16}\$)[\s\S]*?\1/g, "'<data>'");

test('SQL 틀: 대상 표 하나 고정, DDL·권한·지우기 없음, 꼬리표 충돌 피함', () => {
  const rows = [{ code: 'X1', name: "가짜'); drop table public.app_notes; --$fr_0000000000000000$", base_g: 100, serving_g: null, kcal: 1, carb_g: 0, protein_g: 0, fat_g: 0 }];
  let n = 0;
  const random = () => (n++ === 0 ? '0000000000000000' : '1111111111111111');
  const sql = writeSql(rows, { random });
  assert.ok(sql.includes('$fr_1111111111111111$'), '자료에 든 꼬리표는 쓰지 않음');
  const frame = outsideData(sql);
  assert.doesNotMatch(frame, /\b(create|alter|drop|grant|revoke|delete|truncate|policy|function|copy)\b/i);
  const tables = [...frame.matchAll(/\b(?:into|join|from|update)\s+(public\.[a-z_]+)/gi)].map(m => m[1]);
  assert.deepEqual([...new Set(tables)], [TARGET_TABLE]);
  assert.match(frame, /^begin;[\s\S]*on conflict \(code\) do update[\s\S]*commit;\n$/);
  assert.match(writeSql(rows, { finish: 'rollback' }), /rollback;\n$/);
  assert.doesNotMatch(writeSql(rows, { finish: 'rollback' }), /commit;/);
  assert.throws(() => writeSql(rows, { finish: 'commit; drop table x' }));
  const v = outsideData(verifySql(rows));
  assert.match(v, /^select count\(\*\)::int as n from jsonb_to_recordset/);
  assert.throws(() => dollarTag('$fr_0000000000000000$', () => '0000000000000000'));
});

test('묶음: 줄 수·바이트 상한으로 나눔', () => {
  const rows = Array.from({ length: 4500 }, (_, i) => ({ code: `C${i}`, name: '가짜', base_g: 100, serving_g: null, kcal: 1, carb_g: 0, protein_g: 0, fat_g: 0 }));
  assert.deepEqual(batches(rows).map(b => b.length), [2000, 2000, 500]);
  assert.ok(batches(rows, { maxBytes: 1000 }).every(b => Buffer.byteLength(JSON.stringify(b)) <= 1100));
});

// 가짜 DB: 표 하나를 메모리에 두고 고정 틀 SQL만 알아듣는다. 다른 SQL이 오면 실패.
function fakeDb({ precheck = true } = {}) {
  const table = new Map();
  const calls = [];
  const data = sql => JSON.parse(sql.match(/(\$fr_[a-f0-9]{16}\$)([\s\S]*?)\1/)[2]);
  const query = async (sql, { readOnly = false } = {}) => {
    calls.push({ kind: null, readOnly, sql });
    const c = calls.at(-1);
    if (sql.startsWith("select to_regclass('public.app_food_ref')")) { c.kind = 'exists'; return [{ table_exists: true }]; }
    if (sql.startsWith('select\n (select relrowsecurity')) { c.kind = 'precheck'; return [Object.fromEntries(PRECHECK_KEYS.map(k => [k, k === 'anon_none' ? precheck : true]))]; }
    if (sql.startsWith('select count(*)::int as total')) { c.kind = 'count'; return [{ total: table.size, mfds: [...table.values()].filter(r => r.source === 'mfds').length }]; }
    if (sql.startsWith('select count(*)::int as n')) {
      c.kind = 'verify';
      return [{ n: data(sql).filter(r => { const t = table.get(r.code); return t && t.name === r.name && t.kcal === r.kcal && t.serving_g === r.serving_g; }).length }];
    }
    if (sql.startsWith('begin;')) {
      assert.equal(readOnly, false);
      c.kind = sql.endsWith('rollback;\n') ? 'trial' : 'write';
      if (c.kind === 'write') for (const r of data(sql)) table.set(r.code, { ...r, source: 'mfds' });
      return [];
    }
    throw new Error('unexpected SQL');
  };
  return { table, calls, query };
}

async function readyPlan(mode, rows = 5) {
  const lines = [HEADER, ...Array.from({ length: rows }, (_, i) => `F${i},가짜음식${i},음식,100g,${i % 900},1,1,1,200g,`)].join('\n');
  const m = manifestWith([{ id: 'food', url: U1, sha256: sha(Buffer.from(lines)) }], { min: 1, max: 10000 });
  return makeRefPlan({ mode, manifest: m, fetchImpl: fakeFetch({ [U1]: { body: lines } }) });
}

test('run ref-check: 사전 확인 → 시험 적용(취소)까지만, 실제 쓰기 없음', async () => {
  const db = fakeDb();
  const res = await runRefPlan(await readyPlan('ref-check'), db.query);
  assert.equal(res.ok, true, res.summary);
  assert.deepEqual(db.calls.map(c => c.kind), ['exists', 'precheck', 'count', 'trial', 'count']);
  assert.equal(db.table.size, 0);
  assert.ok(db.calls.filter(c => ['exists', 'precheck', 'count'].includes(c.kind)).every(c => c.readOnly));
});

test('run ref-load: 묶음 넣기·값 확인·사후 확인, 두 번 돌려도 같은 결과(멱등)', async () => {
  const db = fakeDb();
  const plan = await readyPlan('ref-load', 2500);
  const first = await runRefPlan(plan, db.query);
  assert.equal(first.ok, true, first.summary);
  assert.equal(db.table.size, 2500);
  assert.deepEqual(db.calls.map(c => c.kind), ['exists', 'precheck', 'count', 'trial', 'count', 'write', 'verify', 'write', 'verify', 'precheck', 'count']);
  const snapshot = JSON.stringify([...db.table]);
  const second = await runRefPlan(plan, db.query);
  assert.equal(second.ok, true);
  assert.equal(JSON.stringify([...db.table]), snapshot);
  assert.doesNotMatch(first.summary + second.summary, /가짜음식/);
});

test('run: 사전 확인 아니오·준비 안 된 plan·값 확인 실패면 멈춤', async () => {
  const bad = fakeDb({ precheck: false });
  const r1 = await runRefPlan(await readyPlan('ref-load'), bad.query);
  assert.equal(r1.ok, false);
  assert.ok(!bad.calls.some(c => ['trial', 'write'].includes(c.kind)));
  assert.match(r1.summary, /anon_none/);

  const db = fakeDb();
  const notReady = await makeRefPlan({ mode: 'ref-load', manifest: manifestWith([{ id: 'food', url: '', sha256: '' }]), fetchImpl: fakeFetch({}) });
  const r2 = await runRefPlan(notReady, db.query);
  assert.equal(r2.ok, false);
  assert.equal(db.calls.length, 0);

  const lying = fakeDb();
  const orig = lying.query;
  lying.query = async (sql, opts) => (sql.startsWith('select count(*)::int as n') ? [{ n: 0 }] : orig(sql, opts));
  const r3 = await runRefPlan(await readyPlan('ref-load'), lying.query);
  assert.equal(r3.ok, false);
  assert.match(r3.summary, new RegExp(REF_REASONS.verify.slice(0, 10).replace(/[()]/g, '\\$&')));
});

test('workflow 입력: ref 모드는 main·version 비움만, 워크플로에 두 모드가 있음', () => {
  assert.doesNotThrow(() => checkRefInputs('ref-load', '123', 'refs/heads/main', ''));
  assert.throws(() => checkRefInputs('ref-load', '123', 'refs/heads/main', '20261212160000'));
  assert.throws(() => checkRefInputs('ref-load', '123', 'refs/heads/other', ''));
  assert.throws(() => checkRefInputs('apply', '123', 'refs/heads/main', ''));
  const yml = readFileSync(new URL('../../.github/workflows/db-migration-apply.yml', import.meta.url), 'utf8');
  assert.match(yml, /options: \[check, tx-probe, dry-run, apply, rollback, ref-check, ref-load\]/);
  assert.doesNotMatch(yml, /secrets\.(?!SUPABASE_ACCESS_TOKEN)/);
});

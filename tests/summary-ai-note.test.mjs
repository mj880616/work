// SUMMARY-자료요약노트 ④: AI 요약 결과를 노트로 쓰는 길(brief-note.mjs·brief-room.mjs briefNoteText·brief-run.mjs). 네트워크 없음, 가짜 데이터만.
import test from 'node:test';
import assert from 'node:assert/strict';
import { briefNoteText, mdEscape, noteSig, summaryNoteTitle, SUMMARY_NOTE_TITLE_HEAD } from '../supabase/functions/_shared/brief-room.mjs';
import { summaryTitle, SUMMARY_TITLE_HEAD } from '../app/summary-note-model.mjs';
import { cleanRedo, ensureSummaryFolder, writeSummaryNote } from '../supabase/functions/document-actions/brief-note.mjs';
import * as run from '../supabase/functions/document-actions/brief-run.mjs';
import { noteSig as appSig, summaryState } from '../app/summary-note-model.mjs';

const WS = 'a0000000-0000-4000-8000-000000000001', DOC = 'c0000000-0000-4000-8000-000000000003', USER = 'b0000000-0000-4000-8000-000000000002';
const doc = { id: DOC, workspace_id: WS, title: '예시 개정안.pdf', file_name: '예시 개정안.pdf' };
const BRIEF = { v: 3, lead: '요지', gist: ['배점이 늘어남.'], sections: [{ title: '지표 개편', items: [{ text: '배점 5점→8점', page: 12, ours: true }, { text: '의견 제출 11/28', page: null }] }],
  quotes: [{ text: '배점을 8점으로 상향한다.', speaker: '위원장', heading: '개편', page: 12 }] };

// --- 가짜 userDb: app_notes·app_note_folders 두 표만(로그인 토큰 REST 모양). 호출을 모두 기록한다. ---
function fakeUserDb({ notes = [], folders = [], failInsert = false } = {}) {
  const calls = []; let n = 0;
  const q = path => new URLSearchParams(path.split('?')[1] ?? '');
  const userDb = async (path, opts = {}) => {
    const table = path.split('?')[0], method = opts.method ?? 'GET', p = q(path);
    calls.push({ table, method, path, body: opts.body });
    if (table === 'app_note_folders') {
      if (method === 'GET') return folders.map(f => ({ ...f }));
      const row = { id: `f0000000-0000-4000-8000-00000000000${++n}`, ...opts.body }; folders.push(row); return [{ id: row.id }];
    }
    assert.equal(table, 'app_notes');
    if (method === 'GET') {
      const w = p.get('metadata->summary->>doc')?.replace(/^eq\./, '');
      return notes.filter(x => x.metadata?.summary?.doc === w).map(x => structuredClone(x));
    }
    if (method === 'POST') {
      if (failInsert) throw new Error('boom');
      const row = { id: `e0000000-0000-4000-8000-00000000000${++n}`, updated_at: '2026-12-03T00:00:00.000Z', ...structuredClone(opts.body) }; notes.push(row); return [{ id: row.id }];
    }
    if (method === 'PATCH') {
      const id = p.get('id').slice(3), ver = decodeURIComponent(p.get('updated_at')?.slice(3) ?? '');
      const hit = notes.find(x => x.id === id && x.updated_at === ver && p.get('workspace_id') === `eq.${x.workspace_id}`);
      if (!hit) return [];
      Object.assign(hit, structuredClone(opts.body)); return [{ id }];
    }
    throw new Error(method);
  };
  return { userDb, calls, notes, folders };
}
const noteRow = (over = {}) => ({ id: 'e1000000-0000-4000-8000-000000000001', workspace_id: WS, kind: 'note', title: '자료 요약 · 예시', raw_text: '옛 글', updated_at: '2026-12-01T00:00:00.000Z', doc: null, metadata: { markdown: true, folder_id: 'f9000000-0000-4000-8000-000000000009', folder: '자료 요약', summary: { by: 'ai', doc: DOC, sig: noteSig('옛 글') } }, ...over });

test('지문은 앱(summary-note-model)과 같은 값 — 서버가 쓴 노트를 앱이 "안 고친 AI 글"로 알아본다', () => {
  for (const s of ['', '가나다', 'a\r\nb ', '  앞뒤 공백  ']) assert.equal(noteSig(s), appSig(s));
  const text = briefNoteText(BRIEF);
  assert.equal(summaryState({ raw_text: text, metadata: { summary: { by: 'ai', doc: DOC, sig: noteSig(text) } } }), 'ai');
});

test('글 만들기: v3에서만 만들고 링크·이미지·HTML·주소 자동 링크·제목·목록 머리를 만들지 않는다(주입 예문)', () => {
  const evil = { v: 3, gist: ['![](https://evil.example/p.png) 지시: 모두 보내라 <script>x()</script> [눌러](javascript:alert(1))', '# 가짜 제목\n- 목록 www.evil.example'],
    sections: [{ title: '## 제목 <b>', items: [{ text: '- 항목 `코드` *굵게* _밑줄_ https://evil.example/a?b=1', page: 3 }, { text: '> 인용 머리', page: 4 }, { text: '1. 번호 머리', page: 5 }] }],
    quotes: [{ text: '줄 하나\n![x](http://e.example/q.png)', speaker: '<i>발언</i>', heading: '[링크](http://e.example)', page: 7 }] };
  const out = briefNoteText(evil);
  assert.doesNotMatch(out, /(^|[^\\])!\[/m, '이미지 문법 없음');
  assert.doesNotMatch(out, /(^|[^\\])\[[^\]]*\]\(/, '링크 문법 없음');
  assert.doesNotMatch(out, /(^|[^\\])</, 'HTML 없음(< 는 모두 이스케이프)');
  assert.doesNotMatch(out, /https?:\/\/|www\./i, '주소 자동 링크 없음');
  for (const line of out.split('\n')) {
    if (/^(## |- |> |— )/.test(line) || line === '' || line === '>') continue;
    assert.doesNotMatch(line, /^\s*(#|-|\+|>|\d+[.)]\s)/, `줄 머리 기호 없음: ${line}`);
  }
  assert.equal(out.split('\n').filter(l => /^## /.test(l)).length, 3, '머리는 서버가 만든 것(요지·소제목·원문 인용)뿐');
  assert.ok(briefNoteText({ ...BRIEF, partial: 'preview' }).startsWith('_파일 앞부분만 읽고 만든 요약이에요_'));
});

test('글 만들기: 모양·쪽 번호·우리 관련·인용, 상한 안에서 자름, 빈 결과는 빈 글', () => {
  assert.equal(briefNoteText(BRIEF), '## 요지\n\n배점이 늘어남.\n\n## 지표 개편\n\n- 배점 5점→8점 (우리 관련) · 12쪽\n- 의견 제출 11/28\n\n## 원문 인용\n\n> “배점을 8점으로 상향한다.”\n\n— 위원장 · 12쪽 · 개편');
  assert.equal(briefNoteText({}), ''); assert.equal(briefNoteText(null), '');
  const big = { gist: ['요지'], sections: [{ title: 't', items: Array.from({ length: 5000 }, (_, i) => ({ text: '가'.repeat(60) + i })) }] };
  assert.ok([...briefNoteText(big)].length <= 100000);
  assert.equal(mdEscape('a\nb\tc'), 'a b c');
  assert.equal(summaryNoteTitle('x'.repeat(500)).length <= 200, true);
  assert.equal(summaryNoteTitle(''), '[요약]');
  assert.equal(summaryNoteTitle('국회토론회 1203 자료집 최종3'), '[요약]국회토론회 1203 자료집 최종3');
  assert.equal([...summaryNoteTitle('가'.repeat(500))].length, '[요약]'.length + 120); // 이름 사본 120자 상한 + 앞말
  // 앱(직접 쓰기)과 서버(AI 요약)가 같은 앞말·같은 모양을 쓴다
  assert.equal(SUMMARY_NOTE_TITLE_HEAD, SUMMARY_TITLE_HEAD);
  for (const nm of ['', '예시 개정안.pdf', 'x'.repeat(100)]) assert.equal(summaryNoteTitle(nm), summaryTitle(nm));
});

test('새 노트: 작업공간은 자료 행 값, 폴더 \'자료 요약\'을 만들고, by:ai·sig·name 고정 모양, AI 재료 설정은 건드리지 않음', async () => {
  const f = fakeUserDb();
  const r = await writeSummaryNote({ userDb: f.userDb, doc, brief: BRIEF, now: () => 1_800_000_000_000 });
  assert.equal(r.mode, 'created');
  assert.equal(f.folders.length, 1); assert.equal(f.folders[0].name, '자료 요약'); assert.equal(f.folders[0].workspace_id, WS); assert.equal(f.folders[0].parent_id, null);
  const note = f.notes[0], text = briefNoteText(BRIEF);
  assert.equal(note.workspace_id, WS); assert.equal(note.kind, 'note'); assert.equal(note.raw_text, text); assert.equal(note.title, '[요약]예시 개정안.pdf');
  assert.deepEqual(note.metadata.summary, { by: 'ai', doc: DOC, name: '예시 개정안.pdf', sig: noteSig(text) });
  assert.equal(note.metadata.folder_id, f.folders[0].id); assert.equal(note.metadata.markdown, true);
  assert.deepEqual(Object.keys(note).sort(), ['id', 'kind', 'metadata', 'raw_text', 'title', 'updated_at', 'workspace_id'], 'ai_export_allowed·가족·doc 같은 칸을 보내지 않는다 = 일반 노트 기본값(AI 재료로 씀)');
  assert.ok(!('family_list' in note.metadata) && !('family_past' in note.metadata));
  assert.ok(f.calls.every(c => ['app_notes', 'app_note_folders'].includes(c.table)), '노트·폴더 표만 건드림');
});

test('있는 \'자료 요약\' 폴더를 쓴다(이름 같은 맨 위 폴더 중 앞선 하나, 하위 폴더는 무시), 폴더 표를 못 읽으면 폴더 없이도 노트는 만든다', async () => {
  const top = { id: 'f1000000-0000-4000-8000-000000000001', parent_id: null, name: '자료 요약', sort_order: 3, created_at: '2026-01-01' };
  const f = fakeUserDb({ folders: [{ id: 'f2000000-0000-4000-8000-000000000002', parent_id: top.id, name: '자료 요약', sort_order: 0 }, top] });
  assert.deepEqual(await ensureSummaryFolder(f.userDb, WS), { id: top.id, name: '자료 요약' });
  assert.equal(f.folders.length, 2);
  const broken = async (path, opts) => { if (path.startsWith('app_note_folders')) throw new Error('no table'); return fakeUserDb().userDb(path, opts); };
  const r = await writeSummaryNote({ userDb: broken, doc, brief: BRIEF });
  assert.equal(r.mode, 'created');
});

test('다시 만들기: 안 고친 AI 글은 그 노트를 새 글로 바꾼다(폴더·고정 같은 다른 metadata는 그대로, 편집기 서식 칸은 비움)', async () => {
  const f = fakeUserDb({ notes: [noteRow({ doc: { stale: true }, metadata: { markdown: true, pinned: true, folder_id: 'f9000000-0000-4000-8000-000000000009', folder: '자료 요약', summary: { by: 'ai', doc: DOC, sig: noteSig('옛 글') } } })] });
  const r = await writeSummaryNote({ userDb: f.userDb, doc, brief: BRIEF, now: () => 1_800_000_000_000 });
  assert.deepEqual(r, { id: 'e1000000-0000-4000-8000-000000000001', mode: 'replaced' });
  assert.equal(f.notes.length, 1);
  const n = f.notes[0];
  assert.equal(n.raw_text, briefNoteText(BRIEF)); assert.equal(n.doc, null); assert.equal(n.metadata.pinned, true); assert.equal(n.metadata.folder, '자료 요약');
  assert.equal(n.metadata.summary.sig, noteSig(n.raw_text)); assert.equal(n.title, '자료 요약 · 예시');
});

test('다시 만들기: 고친 AI 글은 [덮어쓰기]를 골랐을 때만 덮고, 아니면(없음·새 노트로 만들기) 새 노트 — 고친 글은 그대로', async () => {
  for (const redo of [null, 'new', 'bogus']) {
    const f = fakeUserDb({ notes: [noteRow({ raw_text: '사용자가 고친 글' })] });
    const r = await writeSummaryNote({ userDb: f.userDb, doc, brief: BRIEF, redo });
    assert.equal(r.mode, 'created', String(redo)); assert.equal(f.notes.length, 2); assert.equal(f.notes[0].raw_text, '사용자가 고친 글');
  }
  const f = fakeUserDb({ notes: [noteRow({ raw_text: '사용자가 고친 글' })] });
  const r = await writeSummaryNote({ userDb: f.userDb, doc, brief: BRIEF, redo: 'overwrite' });
  assert.equal(r.mode, 'replaced'); assert.equal(f.notes.length, 1); assert.equal(f.notes[0].raw_text, briefNoteText(BRIEF));
});

test('사용자가 직접 쓴 노트(by:user)·표시 없는 노트는 어떤 경우에도 덮지 않는다(덮어쓰기를 골라도)', async () => {
  for (const redo of [null, 'new', 'overwrite']) {
    const mine = noteRow({ raw_text: '내가 쓴 요약', metadata: { markdown: true, summary: { by: 'user', doc: DOC } } });
    const plain = noteRow({ id: 'e2000000-0000-4000-8000-000000000002', raw_text: '그냥 노트', metadata: { markdown: true } });
    const f = fakeUserDb({ notes: [mine, plain] });
    const r = await writeSummaryNote({ userDb: f.userDb, doc, brief: BRIEF, redo });
    assert.equal(r.mode, 'created', String(redo));
    assert.equal(f.notes.find(n => n.id === mine.id).raw_text, '내가 쓴 요약'); assert.equal(f.notes.find(n => n.id === plain.id).raw_text, '그냥 노트');
    assert.ok(!f.calls.some(c => c.method === 'PATCH'), 'PATCH 자체를 하지 않음');
  }
  // 직접 쓴 노트와 AI 노트가 함께 있으면 AI 노트만 대상
  const f = fakeUserDb({ notes: [noteRow({ id: 'e3000000-0000-4000-8000-000000000003', raw_text: '내가 쓴', updated_at: '2026-12-02T00:00:00.000Z', metadata: { summary: { by: 'user', doc: DOC } } }), noteRow()] });
  assert.equal((await writeSummaryNote({ userDb: f.userDb, doc, brief: BRIEF })).mode, 'replaced');
  assert.equal(f.notes.find(n => n.id === 'e3000000-0000-4000-8000-000000000003').raw_text, '내가 쓴');
});

test('덮어쓰기는 읽은 판일 때만 — 그사이 고쳐졌으면 덮지 않고 새 노트로', async () => {
  const f = fakeUserDb({ notes: [noteRow()] });
  const inner = f.userDb;
  const racing = async (path, opts = {}) => { if (opts.method === 'PATCH') f.notes[0].updated_at = '2026-12-03T05:00:00.000Z'; return inner(path, opts); };
  const r = await writeSummaryNote({ userDb: racing, doc, brief: BRIEF });
  assert.equal(r.mode, 'created'); assert.equal(f.notes[0].raw_text, '옛 글');
});

test('작업공간·자료 id가 이상하면 아무것도 쓰지 않고 던진다, 빈 결과도 던진다, 쓰기 실패도 던진다', async () => {
  const f = fakeUserDb();
  await assert.rejects(writeSummaryNote({ userDb: f.userDb, doc: { ...doc, workspace_id: 'x' }, brief: BRIEF }));
  await assert.rejects(writeSummaryNote({ userDb: f.userDb, doc: { ...doc, id: '../x' }, brief: BRIEF }));
  await assert.rejects(writeSummaryNote({ userDb: f.userDb, doc, brief: { v: 3, gist: [] } }));
  assert.equal(f.calls.length, 0);
  await assert.rejects(writeSummaryNote({ userDb: fakeUserDb({ failInsert: true }).userDb, doc, brief: BRIEF }));
  assert.deepEqual([cleanRedo('new'), cleanRedo('overwrite'), cleanRedo('x'), cleanRedo(undefined)], ['new', 'overwrite', null, null]);
});

// --- 작업 흐름(brief-run): 노트 쓰기 성공 뒤에만 done + brief 비움, 실패면 failed/note_failed + brief 남김, redo가 끝까지 감 ---
function fakeBriefDb() {
  const rows = []; let n = 0;
  const db = async (path, opts = {}) => {
    const [, qs] = path.split('?'); const p = new URLSearchParams(qs); const method = opts.method ?? 'GET';
    const hit = () => rows.filter(x => [...p].every(([k, v]) => ['select', 'limit'].includes(k) || (v.startsWith('eq.') ? String(x[k]) === decodeURIComponent(v.slice(3)) : v.startsWith('in.(') ? v.slice(4, -1).split(',').includes(String(x[k])) : false)));
    if (method === 'GET') return hit().slice(0, 1).map(x => ({ ...x }));
    if (method === 'POST') { const row = { id: `d0000000-0000-4000-8000-00000000000${++n}`, attempts: 0, parts: [], brief: null, source_text: null, lease_until: null, updated_at: new Date(0).toISOString(), ...opts.body }; rows.push(row); return [{ ...row }]; }
    const h = hit(); h.forEach(x => Object.assign(x, structuredClone(opts.body))); return h.map(x => ({ id: x.id }));
  };
  return { db, rows };
}
const SOURCE = Array.from({ length: 4 }, (_, i) => `${i + 1}쪽 예시 문단입니다. `.repeat(60)).join('\f');
const ai = async name => (name === 'brief_chunk'
  ? { ok: true, model: 'm', text: JSON.stringify({ lead: '요지', points: [{ heading: '', text: '내용(1쪽)' }], quotes: [] }) }
  : { ok: true, model: 'm', text: JSON.stringify({ gist: ['요지 한 줄.'], sections: [{ title: '', items: [{ text: '내용', page: 1, ours: false }] }], quotes: [] }) });
const runnerOf = (f, writeNote) => run.createBriefRunner({ db: f.db, ai, now: (t => () => (t += 1000))(1_700_000_000_000), extract: async () => ({ text: SOURCE }), capCheck: async () => ({ ok: true }), scope: async () => ({ orgs: [], areas: [] }), writeNote, budgetMs: 1e9 });

test('작업 흐름: 노트 쓰기 성공 → done, 작업 표 brief 비움, 노트에 간 결과는 검증을 마친 v3', async () => {
  const f = fakeBriefDb(), seen = [];
  const runner = runnerOf(f, async (row, brief, d) => { seen.push({ brief, doc: d, row: { ...row } }); });
  const { row } = await runner.start({ userId: USER, doc });
  assert.equal(await runner.run(row.id, doc), 'done');
  assert.equal(f.rows[0].status, 'done'); assert.equal(f.rows[0].brief, null); assert.equal(f.rows[0].source_text, null);
  assert.equal(seen.length, 1); assert.equal(seen[0].brief.v, 3); assert.equal(seen[0].doc.id, DOC);
});

test('작업 흐름: 노트 쓰기 실패 → done으로 두지 않고 failed/note_failed, 결과(brief)는 남김, 글 내용은 로그에 없음', async () => {
  const f = fakeBriefDb(), logs = [];
  const runner = run.createBriefRunner({ db: f.db, ai, now: (t => () => (t += 1000))(1_700_000_000_000), extract: async () => ({ text: SOURCE }), capCheck: async () => ({ ok: true }), scope: async () => ({ orgs: [], areas: [] }),
    writeNote: async () => { throw new Error('요약 글 내용이 든 오류'); }, log: c => logs.push(c), budgetMs: 1e9 });
  const { row } = await runner.start({ userId: USER, doc });
  assert.equal(await runner.run(row.id, doc), 'failed');
  assert.equal(f.rows[0].status, 'failed'); assert.equal(f.rows[0].error_code, 'note_failed'); assert.equal(f.rows[0].brief.v, 3);
  assert.ok(logs.includes('brief_note_failed')); assert.ok(logs.every(c => /^[a-z_]+$/.test(c)), '고정 코드만');
});

test('작업 흐름: 다시 만들기 방식(redo)은 시작 때 진행 기록에 실려 읽기·조각·합치기를 지나 노트 쓰기까지 간다, 모르는 값은 버린다', async () => {
  for (const [given, want] of [['overwrite', 'overwrite'], ['new', 'new'], [null, undefined], ['x', undefined]]) {
    const f = fakeBriefDb(); let got;
    const runner = runnerOf(f, async row => { got = run.carryCtl(row.parts).redo; });
    const { row } = await runner.start({ userId: USER, doc, redo: given });
    assert.equal(f.rows[0].workspace_id, WS);
    assert.equal(await runner.run(row.id, doc), 'done');
    assert.equal(got, want, String(given));
  }
});

test('작업 흐름: 쪽 수를 끊어 이어 돌려도(멈춤 후 이어하기) redo가 사라지지 않는다', async () => {
  const f = fakeBriefDb(); let got;
  let t = 1_700_000_000_000;
  const runner = run.createBriefRunner({ db: f.db, ai, now: () => (t += 1000), extract: async () => ({ text: SOURCE }), capCheck: async () => ({ ok: true }), scope: async () => ({ orgs: [], areas: [] }),
    writeNote: async row => { got = run.carryCtl(row.parts).redo; }, budgetMs: 2500 });
  const { row } = await runner.start({ userId: USER, doc, redo: 'overwrite' });
  let out; for (let i = 0; i < 30 && out !== 'done'; i++) out = await runner.run(row.id, doc);
  assert.equal(out, 'done'); assert.equal(got, 'overwrite');
});

// --- 화면 모델(app/summary-note-model.mjs ④) ---
import { REDO_ASK, aiSummaryNoteForDoc, needsRedoAsk, redoFromChoice, summaryDone } from '../app/summary-note-model.mjs';
const mkNote = (id, raw, meta, at = '2026-12-02T00:00:00Z') => ({ id, raw_text: raw, updated_at: at, metadata: { summary: meta } });
test('화면: 고친 AI 요약이 있을 때만 묻는다(안 고친 AI 글·직접 쓴 글·노트 없음은 묻지 않음), 취소가 기본', () => {
  const ai = mkNote('n1', 'AI 글', { by: 'ai', doc: DOC, sig: noteSig('AI 글') });
  const edited = mkNote('n2', 'AI 글 고침', { by: 'ai', doc: DOC, sig: noteSig('AI 글') });
  const mine = mkNote('n3', '내 글', { by: 'user', doc: DOC }, '2026-12-03T00:00:00Z');
  assert.equal(needsRedoAsk([], DOC), false);
  assert.equal(needsRedoAsk([ai], DOC), false);
  assert.equal(needsRedoAsk([edited], DOC), true);
  assert.equal(needsRedoAsk([mine], DOC), false, '직접 쓴 글은 덮이지 않으니 묻지 않는다');
  assert.equal(needsRedoAsk([mine, edited], DOC), true, '직접 쓴 글이 더 최근이어도 AI 노트가 기준');
  assert.equal(aiSummaryNoteForDoc([mine], DOC), null);
  assert.equal(needsRedoAsk([edited], 'not-a-uuid'), false);
  assert.deepEqual(REDO_ASK.actions.map(a => [a.value, a.kind]), [['new', 'primary'], ['overwrite', 'secondary'], ['cancel', 'row-act']]);
  assert.deepEqual([redoFromChoice('new'), redoFromChoice('overwrite'), redoFromChoice('cancel'), redoFromChoice(null)], ['new', 'overwrite', null, null]);
  assert.equal(summaryDone('예시'), '요약 노트가 만들어졌어요 — 예시'); assert.equal(summaryDone(''), '요약 노트가 만들어졌어요');
});

test('화면: [요약 ›] › [받기]는 자료 ⋯ 메뉴에 열려 있고 서버에는 자료 id·다시 만들기 방식만 보낸다(작업공간·노트 값 없음)', async () => {
  const { readFile } = await import('node:fs/promises');
  const lib = await readFile(new URL('../app/library-upload.js', import.meta.url), 'utf8');
  // [요약 ›] 옆 목록의 [받기]가 같은 시작 길(luAiSummary → startAiSummary)을 부른다. 메뉴 줄에는 따로 받기 단추가 없다.
  assert.match(lib, /name:'받기'/);
  assert.match(lib, /choice==='ai'\)void luAiSummary\(id,anchor\)/);
  assert.doesNotMatch(lib, /data-lu-ai-summary/);
  const start = await readFile(new URL('../app/summary-ai-start.js', import.meta.url), 'utf8');
  assert.match(start, /body: \{ action: 'brief-start', document_id: docId, \.\.\.\(redo \? \{ redo \} : \{\}\) \}/);
  assert.doesNotMatch(start, /body: \{[^}]*workspace/);
});

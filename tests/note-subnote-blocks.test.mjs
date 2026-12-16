// NTB2 하위 노트 블록(docs/design/note-child-blocks.md 3·5·6절 ②): 그리는 규칙·저장 판정·블록 모양·읽기 그리기.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {cleanDoc} from '../app/ed-schema.mjs';
import {placeSubnotes, subnoteIdsIn, removedSubnotes, linkLineId, endOrder, isReportNote, subnoteBlock} from '../app/note-subnote-model.mjs';
import {noteLinkHref} from '../app/note-link-model.mjs';

const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', X = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const kid = (id, created_at, extra = {}) => ({id, created_at, title: id.slice(0, 1), ...extra});
const p = text => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text}]});
const doc = (...content) => ({v: 'ed1', doc: {type: 'doc', content}});
const types = value => value.doc.content.map(n => n.type === 'subnote' ? `sub:${n.attrs.id[0]}` : n.type === 'paragraph' ? `p:${n.content?.[0]?.text || ''}` : n.type);
const linkLine = (id, text = '옛 줄') => ({type: 'paragraph', attrs: {style: 'body2'}, content: [{type: 'text', text, marks: [{type: 'link', attrs: {href: noteLinkHref(id, 'https://desk.example/app/')}}]}]});
const report = (id, occurred_at) => ({id, created_at: '2026-01-01', occurred_at, doc: doc({type: 'record_body', attrs: {rid: id}})});

test('블록 모양: id(소문자 uuid)만, 맨 위 단·접기 안에만 — 모양이 틀리거나 다른 칸 안이면 빠진다', () => {
  const clean = cleanDoc(doc(p('글'), {type: 'subnote', attrs: {id: A.toUpperCase(), title: '새면 안 됨'}}, {type: 'subnote', attrs: {id: 'nope'}},
    {type: 'toggle', content: [p('접기'), {type: 'subnote', attrs: {id: B}}]},
    {type: 'blockquote', content: [{type: 'subnote', attrs: {id: C}}]}));
  const c = clean.doc.content;
  assert.deepEqual(c[1], {type: 'subnote', attrs: {id: A}});
  assert.equal(c.length, 4);
  assert.deepEqual(c[2].content[1], {type: 'subnote', attrs: {id: B}});
  assert.deepEqual(c[3], {type: 'blockquote', content: [{type: 'paragraph', attrs: {style: 'body2'}}]});
  // 접기 첫 줄이 블록이면 빈 ▸ 줄이 앞에 생긴다(첫 줄은 늘 글).
  assert.equal(cleanDoc(doc({type: 'toggle', content: [{type: 'subnote', attrs: {id: A}}]})).doc.content[0].content[0].type, 'paragraph');
});

test('그리는 규칙: 지금 하위 노트를 가리키는 첫 블록만, 옮긴·휴지통·없는 노트·두 번째 블록은 빠진다', () => {
  const kids = [kid(A, '1'), kid(B, '2')];
  const out = placeSubnotes(doc(subnoteBlock(B), p('글'), subnoteBlock(X), subnoteBlock(B), subnoteBlock(A)), kids);
  assert.equal(out.changed, true);
  assert.deepEqual(types(out.value), ['sub:b', 'p:글', 'sub:a']);
  assert.deepEqual(out.ids, [B, A]);
});

test('블록 없는 하위 노트는 본문 끝에 만든 차례로, 빈 본문이면 블록만', () => {
  const kids = [kid(A, '1'), kid(B, '2'), kid(C, '3')];
  assert.deepEqual(types(placeSubnotes(doc(p('머리'), subnoteBlock(B)), kids).value), ['p:머리', 'sub:b', 'sub:a', 'sub:c']);
  assert.deepEqual(types(placeSubnotes(doc({type: 'paragraph', attrs: {style: 'body2'}}), kids).value), ['sub:a', 'sub:b', 'sub:c']);
  assert.deepEqual(types(placeSubnotes(null, kids).value), ['sub:a', 'sub:b', 'sub:c']);
  // 하위 노트도 고칠 블록도 없으면 같은 본문 그대로.
  const same = doc(p('글'));
  assert.equal(placeSubnotes(same, []).value, same);
  assert.equal(placeSubnotes(same, []).changed, false);
});

test('사업 보고 묶음(하위가 모두 회차 노트)은 회차 날짜 최신이 위', () => {
  const kids = [report(A, '2026-01-01T00:00:00Z'), report(B, '2026-03-01T00:00:00Z'), report(C, '2026-02-01T00:00:00Z')];
  assert.ok(isReportNote(kids[0]));
  assert.ok(!isReportNote(kid(A, '1')));
  assert.deepEqual(endOrder(kids).map(k => k.id[0]), ['b', 'c', 'a']);
  assert.deepEqual(types(placeSubnotes(null, kids).value), ['sub:b', 'sub:c', 'sub:a']);
  // NTB3: 묶음 노트 맨 위 빈 줄(서버가 만들 때 둠)은 회차 블록을 붙여도 남는다 — 눌러 바로 쓰는 자리.
  assert.deepEqual(types(placeSubnotes(doc({type: 'paragraph', attrs: {style: 'body2'}}), kids).value), ['p:', 'sub:b', 'sub:c', 'sub:a']);
  // 보통 노트가 하나라도 섞이면 만든 차례.
  assert.deepEqual(endOrder([...kids, kid(X, '0')]).map(k => k.id[0]), ['a', 'b', 'c', 'd']);
});

test('옛 링크 줄(그 하위 노트로 가는 링크만 든 문단)은 그 자리에 블록으로, 끝에 두 번 나오지 않음 — 글이 섞이면 보통 링크', () => {
  assert.equal(linkLineId(linkLine(A)), A);
  const mixed = {type: 'paragraph', content: [{type: 'text', text: '앞 글 '}, ...linkLine(A).content]};
  assert.equal(linkLineId(mixed), '');
  const kids = [kid(A, '1'), kid(B, '2')];
  const out = placeSubnotes(doc(p('머리'), linkLine(A), mixed, linkLine(X)), kids);
  assert.deepEqual(types(out.value), ['p:머리', 'sub:a', 'p:앞 글 ', 'p:옛 줄', 'sub:b']);
  // 접기 안의 링크 줄도(접기 첫 줄은 ▸ 줄이라 그대로).
  const fold = placeSubnotes(doc({type: 'toggle', content: [linkLine(B, '머리'), linkLine(A)]}), kids).value.doc.content;
  assert.deepEqual(fold[0].content.map(n => n.type), ['paragraph', 'subnote']);
  assert.deepEqual(fold.slice(1), [subnoteBlock(B)]);
});

test('저장 판정: 사라진 블록만 휴지통 — 자리 바뀜·잘라 붙여 링크 줄이 된 것·keep 밖(회차·옮긴 노트)은 아님', () => {
  const before = doc(subnoteBlock(A), p('글'), subnoteBlock(B), {type: 'toggle', content: [p('접'), subnoteBlock(C)]});
  assert.deepEqual(subnoteIdsIn(before), [A, B, C]);
  // 자리만 바뀜(끌어 옮기기·접기 밖으로).
  assert.deepEqual(removedSubnotes(before, doc(subnoteBlock(C), subnoteBlock(B), p('글'), subnoteBlock(A))), []);
  // 잘라 붙이기로 링크 줄이 됨 = 남음.
  assert.deepEqual(removedSubnotes(before, doc(linkLine(A), subnoteBlock(B), subnoteBlock(C))), []);
  // B·C 지움.
  assert.deepEqual(removedSubnotes(before, doc(subnoteBlock(A), p('글'))), [B, C]);
  // 회차 노트(keep false)는 빼고.
  assert.deepEqual(removedSubnotes(before, doc(p('글')), id => id !== C), [A, B]);
  // 연 뒤 다른 기기에서 만든 하위 노트(연 때 못 본 블록)는 판정 밖.
  assert.deepEqual(removedSubnotes(doc(subnoteBlock(A)), doc(subnoteBlock(A))), []);
});

test('읽기 그리기: 노트 화면만 제목을 주고(subnote), 공유 페이지·다른 읽기는 블록을 그리지 않는다', () => {
  const src = readFileSync(new URL('../app/ed-render.mjs', import.meta.url), 'utf8');
  assert.match(src, /case 'subnote': \{\n      var got = SUBNOTE \? SUBNOTE\(a\.id\) : null;\n      if \(!got \|\| !got\.title\) return null;/);
  assert.match(src, /SUBNOTE = options && typeof options\.subnote === 'function' \? options\.subnote : null;/);
  // 공유 페이지 읽기(share/)는 subnote를 넘기지 않는다.
  for (const f of ['../share/share.js', '../app/sr-render.mjs']) {
    let text = ''; try { text = readFileSync(new URL(f, import.meta.url), 'utf8'); } catch { continue; }
    assert.doesNotMatch(text, /subnote\s*:/, f);
  }
});

test('편집기: subnote 블록(맨 위 단·접기 안, 붙여넣기로 안 생김), / › 하위 노트가 블록을 넣고, 회차 블록 지우기는 막는다', () => {
  const ed = readFileSync(new URL('../app/ed-editor.js', import.meta.url), 'utf8');
  assert.match(ed, /doc: \{content: '\(block \| top \| sub\)\+'\}/);
  assert.match(ed, /toggle: \{group: 'block', content: '\(paragraph \| heading\) \(block \| sub\)\*'/);
  const spec = ed.slice(ed.indexOf('subnote: {group'), ed.indexOf('...tables,'));
  assert.match(spec, /atom: true, selectable: true, draggable: true, attrs: \{id: \{default: null\}\}/);
  assert.doesNotMatch(spec, /parseDOM/);
  assert.match(ed, /subnote: node => subnoteView\(node\)/);
  assert.match(ed, /const subnoteGuard = new pm\.Plugin\(\{filterTransaction:/);
  const notes = readFileSync(new URL('../app/basket-notes.js', import.meta.url), 'utf8');
  assert.match(notes, /locked:sid => \{ const row = findNote\(sid\); return !!row && isReportNote\(row\) && parentIdOf\(row\) === String\(id\)\.toLowerCase\(\); \}/);
  // 저장 때 판정 → 휴지통 + 되돌리기(2개 이상이면 묻기).
  assert.match(notes, /const goneSubs = subsBase \? removedSubnotes\(subsBase, prep\.value,/);
  assert.match(notes, /if \(goneSubs\.length > 1 && !\(await askConfirm\(/);
  assert.match(notes, /if \(goneSubs\.length\) void sendSubsToTrash\(id, goneSubs, owner\);/);
  const del = readFileSync(new URL('../app/basket-record-delete.js', import.meta.url), 'utf8');
  assert.match(del, /export async function trashSubnotes\(ids,/);
  assert.match(del, /offerUndoNotice\(\{text:`하위 노트 \$\{gone\.length\}개를 휴지통으로 옮겼어요\.`/);
  // 관련 칸에서 상위·하위 노트 뺌.
  assert.match(notes, /const near = new Set\(noteParentReady\(\) \? \[parentIdOf\(selected\), \.\.\.childrenOf\(notes, id\)/);
});

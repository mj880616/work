// SUMMARY-자료요약노트 ③: 옛 브리핑 룸 화면은 없다 — 부르는 모든 곳이 노트의 '자료 요약' 폴더·요약 노트로 간다. 코드 약속 검사(브라우저 시험은 summary-note-menu.spec.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, access } from 'node:fs/promises';
const read = f => readFile(new URL(`../app/${f}`, import.meta.url), 'utf8');
const gone = f => access(new URL(`../app/${f}`, import.meta.url)).then(() => false, () => true);

test('옛 브리핑 룸 화면 파일은 없다(표·DB 허용은 그대로)', async () => {
  for (const f of ['brief-room.js', 'brief-room.css', 'brief-folders-model.mjs', 'brief-edit-model.mjs']) assert.equal(await gone(f), true, f);
});

test('라우터·화면 불러오기: brief는 노트 쪽(basket · pane note)으로 가는 별칭이고 화면 불러오기·모양 목록·사슬에 brief가 없다', async () => {
  const router = await read('app-router.js'), loader = await read('view-loader.js');
  assert.match(router, /pages:'basket',brief:'basket'\}/);
  assert.match(router, /ALIAS_SUB=\{pages:'note',brief:'note'\}/);
  assert.match(loader, /pages:'basket',brief:'basket'\}/);
  assert.doesNotMatch(loader, /brief-room/);
  assert.doesNotMatch(loader, /\n  brief:/);
  assert.doesNotMatch(loader, /signups,brief,/);
});

test('부른 이름 그대로 라우터로: 화면 불러오기 도우미가 brief를 노트 이름으로 먼저 바꿔 버리지 않는다', async () => {
  assert.match(await read('loader-v2.js'), /go\?\.\(control\.dataset\.view\|\|control\.dataset\.goto,\{source:'delegated'\}\)/);
});

test('노트 칸: 자료 요약 폴더 열기 요청을 폴더 표를 읽은 뒤 처리한다', async () => {
  const notes = await read('basket-notes.js'), basket = await read('basket.js');
  assert.match(notes, /SUMMARY_PENDING/);
  assert.match(notes, /findSummaryFolder\(folders\)/);
  assert.match(basket, /summary:!!detail\?\.summary/);
});

test('밑줄 원문 열기·자료 ⋯ 메뉴: 옛 브리핑 화면을 부르는 길이 없다', async () => {
  for (const f of ['note-news-marks.js', 'reading.js', 'library-upload.js']) {
    const src = await read(f);
    assert.doesNotMatch(src, /KPTUBriefOpen/, f);
    assert.doesNotMatch(src, /openOnScreen\('brief'\)/, f);
  }
  const lib = await read('library-upload.js');
  assert.doesNotMatch(lib, /data-lu-brief|luOpenBrief|luLoadBriefs/);
  // 요약 입구는 한 줄: 요약 노트가 있으면 [요약 보기], 없으면 [요약 ›]. 옛 두 줄([요약 받기]·[요약 쓰기])은 없다.
  assert.match(lib, /luSummaryDocs\.has\(id\)\?`<button type="button" data-lu-summary="\$\{luEsc\(id\)\}">요약 보기<\/button>`/);
  assert.match(lib, /data-lu-sum-open="\$\{luEsc\(id\)\}" aria-haspopup="dialog" aria-expanded="false">요약<span/);
  assert.doesNotMatch(lib, /<button[^>]*>요약 받기<\/button>|'요약 쓰기'/);
  assert.match(await read('note-news-marks.js'), /openSummaryOfDoc/);
  assert.match(await read('reading.js'), /openSummaryOfDoc/);
});

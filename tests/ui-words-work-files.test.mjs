import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {targets, jsStrings, htmlStrings} from './ui-words.mjs';
// NAV-파일·읽기합침(2026-11-28 19:54 사용자 결정 "파일 메뉴 하나만 남겨두고 자료실은 '업무 자료'로"): 화면 글자의 '자료실'은 '업무 자료'.
// 주석·코드 이름·서버(라우터 library·Edge library-files·표 이름)는 그대로라 세지 않는다(검사기 tests/ui-words.mjs의 글자 꺼내기를 그대로 쓴다).
// 그대로 두는 글자(바꾸면 실제와 어긋남):
// - 구글 드라이브 안 실제 폴더 이름 '자료실'(서버가 만든 폴더 이름 — 'WORK ON+ › 자료실', Drive "자료실/할 일 첨부", 드라이브 자료실 폴더)
// - 서버(Edge) 오류 글과 글자로 맞춰 실패 코드를 되찾는 표(meeting-server-job.mjs SERVER_TEXT 두 줄) — 서버 글을 바꿀 때 같이 바꾼다.
// 폰 앱(android-app, 따로 출시)·옛 업데이트 기록은 세지 않는다.
const KEEP = [
  ['app/help-content.mjs', "'WORK ON+ › 자료실'"],
  ['app/home-quick.js', 'Drive "자료실/할 일 첨부"'],
  ['app/hwp-drive.js', 'Drive 자료실 폴더'],
  ['app/library-drive-auto.mjs', '드라이브 자료실 폴더'],
  ['app/meeting-server-job.mjs', '자료실에서 Drive를 연결해 주세요.'],
  ['app/meeting-server-job.mjs', "자료실 '회의 녹음' 폴더"],
];
const strings = (f, src) => (/\.(html|xml)$/.test(f) ? htmlStrings(src) : jsStrings(src));

test("화면 글자 '자료실' → '업무 자료'(드라이브 실제 폴더 이름·서버 글 맞춤 표만 그대로)", () => {
  const left = [];
  for (const f of targets().filter(f => f.startsWith('app/') && !f.startsWith('app/release-notes/'))) {
    for (const {text} of strings(f, readFileSync(f, 'utf8'))) {
      if (!text.includes('자료실')) continue;
      let rest = JSON.stringify(text);
      for (const [file, keep] of KEEP) if (file === f) rest = rest.split(JSON.stringify(keep).slice(1, -1)).join('');
      if (rest.includes('자료실')) left.push(`${f}: ${text.slice(0, 80)}`);
    }
  }
  assert.deepEqual(left, [], "화면 글자는 '업무 자료'");
});

test("'업무 자료' 뒤 조사는 받침 없는 꼴(는·를·가·와·로)", () => {
  const bad = [];
  for (const f of targets().filter(f => f.startsWith('app/') && !f.startsWith('app/release-notes/'))) {
    for (const {text} of strings(f, readFileSync(f, 'utf8'))) {
      const m = text.match(/업무 자료(?:은|을|이|과|으로)(?![가-힣])/);
      if (m) bad.push(`${f}: ${text.slice(0, 80)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('대표 자리: 메뉴 하위 줄·화면 제목·찾기 칸·HWP 편집 단추·검색 종류가 업무 자료', () => {
  const html = readFileSync('app/index.html', 'utf8');
  assert.match(html, /<a class="nav-sub-btn" data-view="library" href="\.\/\?view=library">업무 자료<\/a>/);
  assert.match(html, /<h2 class="screen-title">업무 자료<\/h2>/);
  assert.match(html, /<span class="up-clip-t">업무 자료에 업로드<\/span>/);
  assert.match(readFileSync('app/library-upload.js', 'utf8'), /label:'업무 자료에서 찾기'/);
  assert.match(readFileSync('app/global-search-model.mjs', 'utf8'), /\{key: 'document', label: '업무 자료', icon: 'document', chip: true\}/);
  assert.match(readFileSync('app/topbar-actions.js', 'utf8'), /library:'업무 자료'/);
});

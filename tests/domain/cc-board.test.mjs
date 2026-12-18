// CC-현황판주소(요청 #4218): work.bokdoong.com/cc-board 현황판 Worker 규칙 시험.
// 칸 나누기는 CC가 쓰던 생성기(gen2.py)와 같은 결과여야 한다.
import assert from 'node:assert/strict';
import test from 'node:test';
import router from '../../cloudflare/bokdoong-router.mjs';
import {
  bucket, boardSections, classify, mergedToday, prRefs, renderBoard, statusLine, historyCountOf, ccBoardRoute, kstDay
} from '../../cloudflare/cc-board.mjs';

test('bucket: ③ 지금 상태 줄을 gen2.py와 같은 칸으로 나눈다', () => {
  const cases = [
    ['보류 · 사용자 결정으로 멈춤', 'hold'],
    ['펜딩', 'hold'],
    ['**멈춤** · 다른 일 기다림', 'hold'],
    ['사용자 결정 대기 · 시안 고르기', 'user'],
    ['결정 필요 · 두 안 중 하나', 'user'],
    ['사용자 확인 · 폰에서 보기', 'user'],
    ['대기 · 이 결정은 나중', 'todo'], // '결정'이 첫 '·' 앞(머리)에 없으면 사용자 차례가 아니다
    ['진행 — 세션 A', 'work'],
    ['**원인 조사** 중', 'work'],
    ['일부 끝 · ② 남음', 'work'],
    ['거의 끝', 'work'],
    ['대기', 'todo'],
    ['끝남', 'todo'],
    ['', 'todo'],
    ['  진행 ', 'work']
  ];
  for (const [line, want] of cases) assert.equal(bucket(line), want, line);
});

test('statusLine: 머리 다음 첫 글 줄(빈 줄·\\r\\n 건너뜀)', () => {
  assert.equal(statusLine('### ① 요청\n가\n\n### ③ 지금 상태\n진행 — 세션\n다음 줄'), '진행 — 세션');
  assert.equal(statusLine('### ③ 지금 상태\r\n\r\n  **보류** · 이유\r\n'), '**보류** · 이유');
  assert.equal(statusLine('상태 절 없음'), '');
});

test('prRefs: 제목·본문 앞부분의 요청 #번호와 #번호', () => {
  assert.deepEqual([...prRefs('[요청 3640] 노트', '본문 요청 #4218, 관련 #12 #99999 요청3001')].sort(), [3001, 3640, 4218, 99999]);
  const far = `${'가'.repeat(4000)} #4321`;
  assert.equal(prRefs('제목', far).has(4321), false, '본문 4000자 밖은 보지 않는다');
});

test('classify: 진행 + 가리키는 열린 PR → 검사 중, 없으면 만드는 중, 요청 없는 PR은 따로', () => {
  const requests = [
    { number: 4001, title: '[요청] 가', body: '### ③ 지금 상태\n진행 — 세션', url: 'https://github.com/workonplus/work/issues/4001' },
    { number: 4002, title: '[요청] 나', body: '### ③ 지금 상태\n**진행** · 밤샘', url: 'https://github.com/workonplus/work/issues/4002' },
    { number: 4003, title: '[요청] 다', body: '### ③ 지금 상태\n사용자 결정 · 시안', url: 'https://github.com/workonplus/work/issues/4003' },
    { number: 4004, title: '[요청] 라', body: '', url: 'https://github.com/workonplus/work/issues/4004' }
  ];
  const prs = [
    { number: 4110, title: '[A] 가 고침 (요청 #4001)', body: '', draft: false },
    { number: 4105, title: '[A] 가 앞 단계', body: '요청 #4001', draft: true },
    { number: 4120, title: '[STAB] 시험 고침', body: '이슈 #5 관련' },
    { number: 4121, title: '[STAB] 요청 결정 반영', body: '요청 #4003' }
  ];
  const { rows, loose } = classify(requests, prs);
  assert.deepEqual(rows.map(r => [r.number, r.tab, r.now]), [
    [4004, 'todo', ''],
    [4003, 'user', 'PR #4121 · 사용자 결정 · 시안'],
    [4002, 'making', '진행 · 밤샘'],
    [4001, 'review', 'PR #4105 초안 PR #4110 · 진행 — 세션']
  ]);
  assert.equal(rows[0].title, '라');
  assert.deepEqual(loose.map(p => [p.number, p.title]), [[4120, '시험 고침']]);
});

test('boardSections: #3460 본문 정해진 표시 안만 읽는다', () => {
  const body = [
    '# CC 현황판', '- 표시 밖 줄은 읽지 않음',
    '<!-- board:note -->', '', '**main 시험 깨짐** — 앱 반영 멈춤', '<!-- /board:note -->',
    '<!-- board:todo -->', '- 폰에서 시안 보기', '* 2단계 인증', '1. 앱 설치 확인', '설명 줄은 목록 아님', '<!-- /board:todo -->',
    '<!-- board:claude -->', '| 할 일 | 지금 앱(API) | Claude로 | 상태 |', '|---|---|---|---|', '| 요약 | 서버 AI | 대화로 | 열림 |', '| 분류 | 서버 AI |', '<!-- /board:claude -->',
    '<!-- board:plan -->', '| 순서 | 할 일 | 언제 | 상태 |', '|---|---|---|---|', '| 1 | **시안** 확인 | 오늘 | 진행 |', '| 2 | 앱 배포 |', '<!-- /board:plan -->'
  ].join('\r\n');
  const got = boardSections(body);
  assert.equal(got.note, 'main 시험 깨짐 — 앱 반영 멈춤');
  assert.deepEqual(got.todo, ['폰에서 시안 보기', '2단계 인증', '앱 설치 확인']);
  assert.deepEqual(got.claude, [['요약', '서버 AI', '대화로', '열림'], ['분류', '서버 AI', '', '']]);
  assert.deepEqual(got.plan, [['1', '시안 확인', '오늘', '진행'], ['2', '앱 배포', '', '']]);
  assert.deepEqual(boardSections('표시 없음'), { todo: [], claude: [], plan: [], note: '' });
  assert.deepEqual(boardSections('<!-- board:todo -->\n- 닫는 표시 없음').todo, []);
});

test('mergedToday: 한국 시각 오늘 merge된 것만, 늦은 것부터, 끝 (#번호) 뗌', () => {
  const now = Date.parse('2026-12-12T03:00:00Z'); // KST 12/12 12:00
  const got = mergedToday([
    { number: 1, title: '어제 (#1)', at: '2026-12-11T14:59:00Z' }, // KST 12/11 23:59
    { number: 2, title: '자정 직후 (#2)', at: '2026-12-11T15:00:00Z' }, // KST 12/12 00:00
    { number: 3, title: '오전', at: '2026-12-12T01:30:00Z' }
  ], now);
  assert.deepEqual(got, [{ number: 3, title: '오전', time: '10:30' }, { number: 2, title: '자정 직후', time: '00:00' }]);
  assert.equal(kstDay(now), '2026-12-12');
});

// 실제 이름을 저장소 글자로 쓰지 않으려고 코드값으로 둔다.
const NAME = '\uba85\uc9c4';

function sampleData(nowMs) {
  return {
    fetchedAt: nowMs,
    requests: [
      { number: 4218, title: '[요청] 현황판', body: `### ③ 지금 상태\n진행 — ${NAME} 확인 뒤`, url: 'https://github.com/workonplus/work/issues/4218' },
      { number: 4219, title: '[요청] <script>alert(1)</script>', body: '### ③ 지금 상태\n대기', url: 'javascript:alert(1)' }
    ],
    prs: [{ number: 4300, title: '[X] 요청 #4218 페이지', body: '', draft: false, url: 'https://github.com/workonplus/work/pull/4300' }],
    merged: [{ number: 4299, title: '오늘 것 (#4299)', at: new Date(nowMs - 60000).toISOString() }],
    manual: { todo: [`${NAME}: 폰으로 확인`], claude: [['요약', 'API', '대화', '열림']], plan: [['1', `<b>x</b> ${NAME}`, '오늘', '진행']], note: '' }
  };
}

test('renderBoard: 탭 9개·글자 이스케이프·실제 이름 대신 사용자·로컬 저장 없음', () => {
  const nowMs = Date.parse('2026-12-12T03:00:00Z');
  const html = renderBoard(sampleData(nowMs), { nowMs, historyCount: 12 });
  for (const name of ['사용자 차례 0', '시작 전 1', '보류 0', '만드는 중 0', '검사 중 1', '끝남(오늘) 1', '작업 순서 1', 'Claude로 할 일 1', '개발 기록 12']) {
    assert.ok(html.includes(`>${name}<`), name);
  }
  assert.ok(html.includes('href="#review"'));
  assert.ok(!html.includes('<script>alert'), '제목을 이스케이프한다');
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(!html.includes('javascript:'), 'GitHub 주소가 아니면 링크를 바꾼다');
  assert.ok(!html.includes(NAME), '화면 글자에 실제 이름을 쓰지 않는다');
  assert.ok(html.includes('사용자 확인 뒤'));
  assert.ok(html.includes('<h2>사용자 할 일</h2>'));
  assert.ok(html.includes('PR #4300 · 진행'));
  // 브라우저 저장 이름은 저장소 저장 검사(browser-storage-audit)가 글자로 찾으므로 조립해서 본다.
  for (const name of [['local', 'Storage'], ['session', 'Storage'], ['indexed', 'DB']].map(parts => parts.join(''))) {
    assert.ok(!html.includes(name), `고른 탭은 주소 #으로만(${name} 없음)`);
  }
  assert.ok(!/\sstyle="/.test(html), 'CSP 해시 밖 인라인 style 속성 없음');
  assert.ok(html.includes('data-first="todo"'), '맨 처음 칸은 건수 있는 첫 칸');
});

test('renderBoard: 작업 순서 탭 — 표 그리기·이스케이프·빈 절 안내·탭 설명', () => {
  const nowMs = Date.parse('2026-12-12T03:00:00Z');
  const html = renderBoard(sampleData(nowMs), { nowMs });
  assert.ok(html.includes('<section data-tab="plan"><table'));
  assert.ok(html.includes('<th>순서</th><th>할 일</th><th>언제</th><th>상태</th>'));
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt; 사용자'), '이스케이프·낱말 거르기');
  assert.ok(!html.includes('<b>x</b>'));
  assert.ok(html.includes('남은 일 전체와 순서·완료 예정 — CC가 2시간마다 고침'));
  const empty = renderBoard({ ...sampleData(nowMs), manual: undefined }, { nowMs });
  assert.ok(empty.includes('<section data-tab="plan"><div class="sub">작업 순서를 아직 적지 않았어요</div>'));
  assert.ok(empty.includes('>작업 순서 0<'), '절이 없어도 탭은 보인다');
});

test('renderBoard: 옛 자료로 그릴 때 한 줄 알림', () => {
  const nowMs = Date.now();
  assert.ok(renderBoard(sampleData(nowMs - 600000), { nowMs, stale: true }).includes('새 자료를 불러오지 못했어요'));
});

test('ccBoardRoute: work.bokdoong.com의 두 경로만', () => {
  assert.equal(ccBoardRoute('work.bokdoong.com', '/cc-board'), 'page');
  assert.equal(ccBoardRoute('work.bokdoong.com', '/cc-board/'), 'page');
  assert.equal(ccBoardRoute('work.bokdoong.com', '/cc-board/history.json'), 'history');
  assert.equal(ccBoardRoute('workonplus.com', '/cc-board'), null, '앱 주소(로그인 출처)에는 두지 않는다');
  assert.equal(ccBoardRoute('work.bokdoong.com', '/cc-board/x'), null);
  assert.equal(historyCountOf('{"count":4123,"rows":[]}'), 4123);
  assert.equal(historyCountOf('<html>'), null);
});

function issue(number, extra = {}) {
  return { number, title: `[요청] 일 ${number}`, body: '### ③ 지금 상태\n대기', html_url: `https://github.com/workonplus/work/issues/${number}`, labels: [{ name: '요청' }], ...extra };
}

class MemoryCache {
  constructor() { this.store = new Map(); }
  async match(request) { const hit = this.store.get(request.url); return hit ? hit.clone() : undefined; }
  async put(request, response) { this.store.set(request.url, response.clone()); }
}

async function call(url, fetchImpl, { method = 'GET', cache = null, env = {} } = {}) {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const seen = [];
  globalThis.fetch = async (input, init) => { seen.push({ url: String(input), init }); return fetchImpl(String(input), init); };
  if (cache) globalThis.caches = { default: cache }; else delete globalThis.caches;
  try {
    const response = await router.fetch(new Request(url, { method, headers: { Cookie: 'session=private' } }), env, { waitUntil() {} });
    return { response, seen };
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCaches) globalThis.caches = originalCaches; else delete globalThis.caches;
  }
}

function fakeGitHub(url) {
  if (url.includes('/issues?state=open')) {
    return Response.json([issue(4218, { body: '### ③ 지금 상태\n진행' }), issue(4217), { number: 4300, title: '[X] 요청 #4218', body: '', draft: false, html_url: 'https://github.com/workonplus/work/pull/4300', pull_request: {}, labels: [] }, { number: 9, title: '라벨 없는 이슈', body: '', labels: [] }]);
  }
  if (url.includes('/issues?state=closed')) return Response.json([]);
  if (url.endsWith('/issues/3460')) return Response.json({ number: 3460, body: '<!-- board:note -->\n알림 한 줄\n<!-- /board:note -->' });
  return new Response('no', { status: 404 });
}

test('Worker: GitHub 공개 REST로 그리고 noindex·CSP·nosniff, 쿠키를 GitHub에 넘기지 않음, 토큰은 선택', async () => {
  const { response, seen } = await call('https://work.bokdoong.com/cc-board', fakeGitHub);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
  assert.match(response.headers.get('Content-Security-Policy'), /default-src 'none'; script-src 'sha256-[A-Za-z0-9+/=]+'; style-src 'sha256-/);
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  const html = await response.text();
  assert.ok(html.includes('검사 중 1') && html.includes('시작 전 1') && html.includes('알림 한 줄'));
  assert.ok(!html.includes('라벨 없는 이슈'));
  assert.ok(seen.every(({ url }) => url.startsWith('https://api.github.com/repos/workonplus/work/')));
  assert.ok(seen.every(({ init }) => !init?.headers?.Cookie && !init?.headers?.Authorization), '익명 요청');
  const withToken = await call('https://work.bokdoong.com/cc-board', fakeGitHub, { env: { GITHUB_READ_TOKEN: 'read-only' } });
  assert.ok(withToken.seen.every(({ init }) => init.headers.Authorization === 'Bearer read-only'));
  const policy = response.headers.get('Content-Security-Policy');
  const scriptHash = /script-src '(sha256-[^']+)'/.exec(policy)[1];
  const { createHash } = await import('node:crypto');
  const inline = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  assert.equal(`sha256-${createHash('sha256').update(inline).digest('base64')}`, scriptHash, 'CSP 해시가 실제 스크립트와 같다');
});

test('Worker: 5분 캐시 — 두 번째 열기는 GitHub를 부르지 않음, 실패하면 옛 자료 또는 한 줄', async () => {
  const cache = new MemoryCache();
  const first = await call('https://work.bokdoong.com/cc-board', fakeGitHub, { cache });
  assert.equal(first.response.status, 200);
  assert.equal(first.seen.length, 3);
  const second = await call('https://work.bokdoong.com/cc-board', () => { throw new Error('부르면 안 됨'); }, { cache });
  assert.equal(second.response.status, 200);
  assert.equal(second.seen.length, 0);
  // 새 자료 칸이 지나고(지움) GitHub가 실패하면 하루 보관한 옛 자료로 그리고 한 줄 알림.
  for (const key of [...cache.store.keys()]) if (key.endsWith('/fresh')) cache.store.delete(key);
  const stale = await call('https://work.bokdoong.com/cc-board', () => new Response('limit', { status: 403 }), { cache });
  assert.equal(stale.response.status, 200);
  assert.ok((await stale.response.text()).includes('새 자료를 불러오지 못했어요'));
  const failed = await call('https://work.bokdoong.com/cc-board', () => new Response('limit', { status: 403 }));
  assert.equal(failed.response.status, 503);
  const text = await failed.response.text();
  assert.ok(text.includes('불러오지 못했어요'));
  assert.equal(failed.response.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
});

test('Worker: 개발 기록은 Pages 배포물 history.json을 그대로, 실패는 503', async () => {
  const body = '{"count":2,"rows":[{"n":1}]}';
  const ok = await call('https://work.bokdoong.com/cc-board/history.json', url => (url === 'https://workonplus.github.io/work/cc-board/history.json' ? new Response(body) : new Response('', { status: 404 })));
  assert.equal(ok.response.status, 200);
  assert.equal(await ok.response.text(), body);
  assert.equal(ok.response.headers.get('X-Robots-Tag'), 'noindex, nofollow, noarchive');
  const bad = await call('https://work.bokdoong.com/cc-board/history.json', () => new Response('<html>'));
  assert.equal(bad.response.status, 503);
});

test('Worker: 쓰기 동작 없음 — GET·HEAD 말고는 405, /cc-board/는 /cc-board로', async () => {
  const post = await call('https://work.bokdoong.com/cc-board', fakeGitHub, { method: 'POST' });
  assert.equal(post.response.status, 405);
  assert.equal(post.seen.length, 0);
  const slash = await call('https://work.bokdoong.com/cc-board/', fakeGitHub);
  assert.equal(slash.response.status, 301);
  assert.equal(slash.response.headers.get('Location'), 'https://work.bokdoong.com/cc-board');
  const head = await call('https://work.bokdoong.com/cc-board', fakeGitHub, { method: 'HEAD' });
  assert.equal(head.response.status, 200);
});

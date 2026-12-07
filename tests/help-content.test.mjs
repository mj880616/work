// HELP-메뉴안쓰는법 · HELP-처음쓰는사람안내: 쓰는 법 글 한 곳(app/help-content.mjs)이 메뉴 목록·이름과 묶여 있는지, 운영자 메뉴 줄이 기능 목록으로만 생기는지,
// 공개 저장소에 실제 이름이 들어가지 않는지 본다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import {ITEMS, PROFILE_VIEWS, featureOfView} from '../app/menu-model.mjs';
// NAV-파일·읽기합침: 메뉴 칸 화면 + 하위 줄 화면(업무 자료·읽을 거리·저장한 글·아스날) + 내 프로필 화면 소식 줄 화면(통화·텔레그램 소식). [읽기] 칸은 첫 하위 화면을 열어 자기 줄이 없다.
const SCREENS = [...ITEMS.filter(i => !i.firstSub).map(i => ({id: i.id, label: i.label})), ...ITEMS.flatMap(i => (i.sub || []).map(s => ({id: s.view, label: s.label}))), ...PROFILE_VIEWS.map(v => ({id: v.view, label: v.label}))];
import {GROUPS, TOPIC_IDS, topic, helpGroups, matchTopic, notesFor, FIRST_USE, APP_GUIDE, DEVICES, deviceOf, PRIVACY_LINES} from '../app/help-content.mjs';
import {OPERATOR_ORG_ORDER} from './org-order-fixture.mjs';

test('모든 메뉴가 쓰는 법에 한 줄씩 있고, 이름은 메뉴 이름 그대로다', () => {
  const listed = GROUPS.flatMap(g => g.topics);
  assert.equal(new Set(listed).size, listed.length, '같은 줄이 두 번 나오지 않는다');
  // NAV-조직사업하위줄: [조직·사업]은 하위 줄 칸(firstSub)이라 SCREENS에 칸 자체가 아니라 하위 줄 셋(조직 관리·사업 관리·주간 보고)이 들어온다.
  // [주간 보고](weekly)는 이 PR 전에도 쓰는 법 줄이 없었다(홈에서 옮겨 온 화면 — 줄 더하기는 글을 새로 쓰는 일이라 따로, PR 본문 '범위 밖 발견사항').
  const NO_TOPIC_YET = new Set(['weekly']);
  for (const item of SCREENS.filter(s => !NO_TOPIC_YET.has(s.id))) {
    assert.ok(listed.includes(item.id), `${item.label}(${item.id}) 줄이 목차에 있다`);
    // NAV-조직사업합침: [조직·사업](team) 줄은 맨 앞 큰 탭 이름 '조직 관리', 큰 탭 [사업 관리](meetings)도 따로 한 줄.
    if (item.id === 'team') assert.equal(topic('team').label, '조직 관리');
    else assert.equal(topic(item.id).label, item.label, `${item.id} 이름은 menu-model.mjs label`);
  }
  assert.equal(topic('library').label, '업무 자료');
  assert.equal(topic('meetings').label, '사업 관리');
  for (const id of listed) assert.ok(TOPIC_IDS.includes(id), `${id} 글이 있다`);
});

test('줄마다 한 줄 요약·설명, 메뉴 줄은 따라하기·화면 그림·열기가 있다', () => {
  // 아스날은 경기 기록 자료에 실제 선수 이름이 있어 그림을 찍지 않는다(tests/app-e2e/help-shots/capture.mjs).
  // 자료 요약(brief)은 SUMMARY-자료요약노트 ③부터 노트 화면 안의 폴더라 따로 찍은 그림이 없다(노트 줄 그림이 그 화면).
  // 블로그(blog)는 운영자 본인 블로그라 그림을 찍지 않는다(BLOG ③ — 화면에 올린 글 제목이 들어간다).
  const NO_SHOT = new Set(['arsenal', 'brief', 'blog', 'recs']); // recs: 읽기 › 추천은 화면 그림을 아직 찍지 않았다(READ-추천 ③ 범위 밖, 그림 찍기 설정 tests/app-e2e/help-shots)
  for (const id of TOPIC_IDS) {
    const t = topic(id);
    assert.ok(t.short && t.lead, `${id} 한 줄·설명`);
    assert.equal(t.ex, undefined, `${id} 글자로 그린 예시 화면은 없앴다(그림으로)`);
    if (!SCREENS.some(i => i.id === id) && id !== 'profile') continue;
    assert.ok(t.steps?.length >= 1 && t.steps.length <= 4, `${id} 따라하기 1~4줄`);
    if (!NO_SHOT.has(id)) assert.ok(t.shots?.length, `${id} 화면 그림`);
    assert.ok(t.open, `${id} 열기`);
  }
  assert.ok(topic('basics').shots.length === 2, '어디서나 쓰는 동작: 줄 밀기 그림 두 장');
});

// HELP-그림(S71-33): 그림은 app/help-shots/에 있고, 줄마다 alt 글이 있고, 한 장 120KB 이하·폭 390 비율(높이 h)이다. 쓰지 않는 그림 파일은 없다.
const SHOT_DIR = new URL('../app/help-shots/', import.meta.url);
function webpSize(buf) {
  assert.equal(buf.toString('ascii', 0, 4), 'RIFF'); assert.equal(buf.toString('ascii', 8, 12), 'WEBP');
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8 ') return {w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff};
  if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return {w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1}; }
  if (kind === 'VP8X') return {w: buf.readUIntLE(24, 3) + 1, h: buf.readUIntLE(27, 3) + 1};
  throw new Error('모르는 webp ' + kind);
}
test('화면 그림: 파일·alt·크기 상한·비율, 남는 파일 없음', () => {
  const used = new Set();
  for (const id of TOPIC_IDS) for (const s of topic(id).shots || []) {
    assert.match(s.file, /^[a-z-]+\.webp$/, `${id} 그림 이름`);
    assert.ok(typeof s.alt === 'string' && s.alt.trim().length >= 8, `${id} ${s.file} alt 글`);
    const buf = readFileSync(new URL(s.file, SHOT_DIR));
    assert.ok(buf.length <= 120 * 1024, `${s.file} ${buf.length}바이트 — 한 장 120KB 이하`);
    const {w, h} = webpSize(buf);
    assert.ok(Math.abs(w / h - 390 / s.h) < 0.01, `${s.file} 비율 390×${s.h} (실제 ${w}×${h})`);
    used.add(s.file);
  }
  const files = readdirSync(SHOT_DIR);
  assert.deepEqual(files.filter(f => !used.has(f)), [], '쓰는 법 글에 없는 그림 파일');
  assert.ok(files.reduce((n, f) => n + statSync(new URL(f, SHOT_DIR)).size, 0) <= 600 * 1024, '그림 모두 600KB 이하');
});

test('지운 기능·옛 단추 이름은 쓰는 법에 없다', () => {
  const text = TOPIC_IDS.map(id => { const t = topic(id); return [t.label, t.short, t.lead, ...(t.when || []), ...(t.steps || []), ...(t.notes || []), ...(t.extra || []).map(x => x.text), ...(t.shots || []).map(s => s.alt)].join('\n'); }).join('\n');
  for (const gone of ['참고 묶음', '[정리', '사진 정리', '[+ 노트]', '[+ 자료]', '[자료 넣기]', '완료하거나 보관', '맨 위 입력칸', '소속(', '직책', '쓰는 법 ›', '원장', '공유 페이지 메뉴', '드라이브에서 가져오기'])
    assert.ok(!text.includes(gone), `'${gone}' 없음`);
});

test('알아 둘 것: 기능 목록에 있을 때만 보이는 줄(사진 내용 찾기)', () => {
  const photo = topic('photos');
  const line = photo.extra[0].text;
  assert.ok(!notesFor(photo, null).includes(line), '기능 목록을 못 읽으면 없음');
  assert.ok(!notesFor(photo, []).includes(line), '기능이 없으면 없음');
  assert.ok(notesFor(photo, ['photo_content']).includes(line), '기능이 있으면 있음');
  assert.deepEqual(notesFor(topic('note'), []), topic('note').notes);
});

test('운영자 기능 메뉴 줄은 서버 기능 목록에 있을 때만(못 읽으면 넣지 않음)', () => {
  const ids = gs => gs.flatMap(g => g.topics.map(t => t.id));
  const operator = SCREENS.map(i => i.id).filter(id => featureOfView(id));
  assert.deepEqual(operator.sort(), ['arsenal', 'blog', 'calls', 'outside', 'recs', 'telegram']);
  for (const features of [null, [], ['files']]) {
    const got = ids(helpGroups(features));
    for (const id of operator) assert.ok(!got.includes(id), `${JSON.stringify(features)}: ${id} 줄 없음`);
    assert.ok(!helpGroups(features).some(g => g.id === 'operator'), '빈 운영자 묶음 없음');
  }
  const all = ids(helpGroups(operator.map(featureOfView)));
  for (const id of operator) assert.ok(all.includes(id), `운영자: ${id} 줄 있음`);
  assert.deepEqual(helpGroups([])[0].topics.map(t => t.id), ['team', 'meetings', 'brief'], "맨 위 '많이 쓰는 곳'");
  assert.deepEqual(helpGroups([])[1].topics.map(t => t.id), ['basics'], "다음 '어디서나'");
  assert.equal(helpGroups([]).flatMap(g => g.topics).length, 16, '운영자 기능 없는 계정 16줄');
});

test('찾기는 이름·설명·따라하기 글에서 낱말을 모두 찾는다', () => {
  assert.ok(matchTopic(topic('team'), '전체 표'));
  assert.ok(matchTopic(topic('brief'), '원문으로 연결한'));
  assert.deepEqual(TOPIC_IDS.filter(id => matchTopic(topic(id), '원문으로 연결한')), ['brief']);
  assert.ok(!matchTopic(topic('team'), '스캔'));
  assert.ok(matchTopic(topic('home'), '  '));
});

test('빈 화면 안내 둘은 3단계, 앱 내려받기는 네 기기', () => {
  assert.deepEqual(Object.keys(FIRST_USE), ['team', 'meetings']);
  for (const fu of Object.values(FIRST_USE)) { assert.equal(fu.steps.length, 3); assert.ok(fu.title && fu.sub && fu.action); }
  assert.deepEqual(DEVICES.map(d => d.id), ['android', 'iphone', 'windows', 'mac']);
  for (const d of DEVICES) assert.ok(APP_GUIDE[d.id].steps.length === 3, `${d.id} 3단계`);
  assert.equal(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'iphone');
  assert.equal(deviceOf('Mozilla/5.0 (Linux; Android 14; SM-F956N)'), 'android');
  assert.equal(deviceOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), 'mac');
  assert.equal(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');
  assert.deepEqual([...PRIVACY_LINES], ['내가 기록한 내용은 운영자가 볼 수 없습니다.', '운영자에게 제공되는 정보: 이메일주소, 가입일, 마지막 사용 시각.', '제공되지 않는 정보: 유저가 기록·업로드한 정보.']);
});

test('쓰는 법 글에 실제 노조·조직 이름이 없다(예시는 지어낸 이름)', () => {
  const text = readFileSync(new URL('../app/help-content.mjs', import.meta.url), 'utf8');
  const real = OPERATOR_ORG_ORDER.groups.flatMap(g => [g.name, ...g.orgs]);
  for (const name of [...real, ...OPERATOR_ORG_ORDER.hidden, '공공운수']) assert.ok(!text.includes(name), `${name} 없음`);
});

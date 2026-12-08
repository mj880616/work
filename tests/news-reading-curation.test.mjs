// READ-큐레이션(사용자 2026-12-04): 읽을 거리에 취미·생활·책·문화·역사 묶음(region life·culture·history, beat leisure) 매체를 더했다.
// 카탈로그 모양·묶음 이름·거르기 규칙·추천 재료 분리(업무 묶음 한도를 밀어내지 않음)·화면 매체 고르기 줄을 본다. 네트워크 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const C = await import('../supabase/functions/_shared/news-catalog.ts');
const R = await import('../supabase/functions/_shared/news-rank.ts');
const RR = await import('../supabase/functions/_shared/read-rank.ts');
const M = await import('../app/news-clipping-model.mjs');
const {mediaRows, newsKeysOf, mediaName} = await import('../app/now-model.mjs');

const LEISURE = C.NEWS_CATALOG.filter(s => ['life', 'culture', 'history'].includes(s.region));

test('카탈로그: 새 묶음 매체는 키·https 피드·호스트·beat leisure·기본 켬·본문 안 읽음·하루 상한', () => {
  assert.ok(LEISURE.length >= 39, `새 묶음 매체 ${LEISURE.length}곳`);
  for (const s of LEISURE) {
    assert.match(s.key, /^news-[a-z0-9-]{1,34}$/);
    assert.equal(s.beat, 'leisure', s.key);
    assert.deepEqual([s.on, s.take, s.extract, s.mode], [true, 'all', false, 'rss'], s.key);
    assert.ok(Number.isInteger(s.daily) && s.daily >= 1 && s.daily <= 6, `${s.key}: 하루 상한 1~6`);
    assert.ok(['ko', 'en'].includes(s.lang), s.key);
    assert.equal(s.paid, undefined, `${s.key}: 유료 매체 아님`);
    for (const l of s.lists) {
      const u = new URL(l);
      assert.equal(u.protocol, 'https:', l);
      assert.ok(s.hosts.includes(u.host), `${s.key}: 피드 호스트가 hosts 안`);
      assert.equal(u.port, ''); assert.equal(u.username, '');
    }
  }
  assert.equal(new Set(C.NEWS_SOURCE_KEYS).size, C.NEWS_SOURCE_KEYS.length, '키 중복 없음');
  const urls = C.NEWS_CATALOG.flatMap(s => s.lists);
  assert.equal(new Set(urls).size, urls.length, '피드 주소 중복 없음');
  for (const r of ['life', 'culture', 'history']) {
    assert.ok(C.NEWS_REGIONS.includes(r), r);
    assert.ok(LEISURE.filter(s => s.region === r).length >= 10, `${r}: 10곳 이상`);
  }
  // 한국어 매체도 있다(국내 우선 목표 — 확인된 곳만).
  assert.ok(LEISURE.some(s => s.lang === 'ko'));
  // 기존 묶음은 그대로: 앞 21곳 + 노동·국내 매체 키가 지워지지 않았다.
  for (const k of ['news-simonwillison', 'news-arseblog', 'news-slownews', 'news-labortoday', 'news-khan']) assert.ok(C.newsSourceByKey(k), k);
  assert.equal(C.publicNewsCatalog().find(s => s.key === LEISURE[0].key).region, LEISURE[0].region);
});

test('거르기: leisure 묶음은 종합지의 문화·생활 빼기를 받지 않고 등급 3·분야 비움', () => {
  const s = C.newsSourceByKey('news-guardian-film');
  const pick = (title, url) => R.newsPick({source: s, list: s.lists[0], title, url, category: 'Film'});
  assert.deepEqual(pick('A fake film review', 'https://www.theguardian.com/film/2026/dec/01/fake'), {rank: 3, field: null});
  // 같은 글을 종합지(섞인 피드)가 냈다면 문화·생활 분야는 뺀다 — 규칙은 매체 묶음으로만 갈린다.
  assert.equal(R.newsPick({source: {lists: ['https://y.test/rss'], mixedAs: 'society'}, list: 'https://y.test/rss', title: 'A fake film review', url: 'https://y.test/culture/1', category: '문화'}), null);
});

test('추천 재료: 새 묶음은 업무 읽을 거리 묶음과 따로 읽는다(한도를 밀어내지 않음), 글 묶음은 reads', () => {
  const work = new Set(RR.READS_GROUP_KEYS), leisure = new Set(RR.READS_LEISURE_KEYS);
  assert.ok(leisure.size >= 39);
  for (const k of leisure) assert.ok(!work.has(k), `${k}: 두 묶음에 모두 있으면 안 됨`);
  for (const k of ['news-khan-opinion', 'news-psi', 'news-simonwillison', 'news-arseblog', 'news-guardian-opinion']) assert.ok(work.has(k), `${k}: 업무 묶음 유지`);
  assert.ok(!work.has('news-khan'), '국내 일반 기사는 읽을 거리 묶음이 아님');
  // 국내 뉴스 밖 매체 전체 = 두 묶음의 합
  const nonDomestic = C.NEWS_CATALOG.filter(s => s.region !== 'domestic').map(s => s.key).sort();
  assert.deepEqual([...work, ...leisure].sort(), nonDomestic);
  // 영어 글도 외국이 아니라 reads(외국 글 자리·상한에 섞이지 않음)
  assert.equal(RR.newsGroupOf('news-guardian-film', 'en'), 'reads');
  assert.equal(RR.newsGroupOf('news-khan-culture', 'ko'), 'reads');
  assert.equal(RR.newsGroupOf('news-guardian-opinion', 'en'), 'foreign');
});

test('화면: 매체 고르기에 새 묶음이 정해진 순서로 나오고 묶음 이름·거르기가 맞다', () => {
  assert.deepEqual(M.REGIONS.map(g => g.key), ['domestic', 'opinion', 'tech', 'football', 'life', 'culture', 'history', 'foreign']);
  const nc = [{key: 'news-a', name: 'Fake A', region: 'domestic'}, {key: 'news-l', name: 'Fake Life', region: 'life'}, {key: 'news-c', name: 'Fake Culture', region: 'culture'},
    {key: 'news-h', name: 'Fake History', region: 'history'}, {key: 'news-e', name: 'Fake Wire', region: 'foreign'}];
  const rows = mediaRows({tab: 'media', nc, non: nc.map(s => s.key)}).all;
  assert.deepEqual(rows.map(r => r.id), ['all', 'r:domestic', 'n:news-a', 'r:life', 'n:news-l', 'r:culture', 'n:news-c', 'r:history', 'n:news-h', 'r:foreign', 'n:news-e']);
  assert.deepEqual(newsKeysOf('r:culture', nc), ['news-c']);
  assert.equal(mediaName('r:life', {nc}), '취미·생활');
  assert.equal(mediaName('r:culture', {nc}), '책·문화');
  assert.equal(mediaName('r:history', {nc}), '역사');
  // 서버 응답 정리: 새 묶음은 국내로 바뀌지 않는다.
  const norm = M.normalizeCatalog({sources: nc.map(s => ({...s, lang: 'en'}))});
  assert.deepEqual(norm.map(s => s.region), ['domestic', 'life', 'culture', 'history', 'foreign']);
});

test('기본 관심 주제: 서버 사본과 화면 사본이 같다(이번 작업은 기본 주제를 바꾸지 않음)', async () => {
  const {DEFAULT_READ_TOPIC_NAMES} = await import('../app/home-read-topics.mjs');
  assert.deepEqual([...RR.DEFAULT_READ_TOPICS.map(t => t.topic)], [...DEFAULT_READ_TOPIC_NAMES]);
  assert.equal(DEFAULT_READ_TOPIC_NAMES.length, 9);
});

// READ-한국어매체(사용자 2026-12-05 "한국어 매체도 좀 더 찾아봐"): 한국어 매체를 더했다. 번역 호출은 늘지 않는다(한국어 글은 제목 번역 대상이 아님).
const KO_ADDED = ['news-vogue-kr', 'news-wkorea', 'news-allurekorea', 'news-maisonkorea', 'news-noblesse', 'news-readersnews', 'news-mhns', 'news-chosun-culture', 'news-yna-culture', 'news-segye-culture'];
test('한국어 매체: 새로 더한 곳은 한국어·같은 큐레이션 규칙이고 묶음마다 한국어 매체가 있다', () => {
  for (const k of KO_ADDED) {
    const s = C.newsSourceByKey(k);
    assert.ok(s, k);
    assert.equal(s.lang, 'ko', k);
    assert.ok(['life', 'culture'].includes(s.region), k);
    assert.deepEqual([s.beat, s.on, s.take, s.extract, s.mode], ['leisure', true, 'all', false, 'rss'], k);
  }
  const ko = r => LEISURE.filter(s => s.region === r && s.lang === 'ko').length;
  assert.ok(ko('life') >= 5 && ko('culture') >= 5, `한국어 취미·생활 ${ko('life')}곳·책·문화 ${ko('culture')}곳`);
  // 한국어 새 매체도 업무 묶음과 따로 읽는 추천 재료 묶음에 든다.
  for (const k of KO_ADDED) assert.ok(RR.READS_LEISURE_KEYS.includes(k), k);
});

test('번역 호출 불변: 수집은 매체 lang을 그대로 글에 적고, 제목 번역 조회는 한국어 글을 뺀다', () => {
  const src = readFileSync(new URL('../supabase/functions/news-feed/handler.ts', import.meta.url), 'utf8');
  assert.match(src, /lang: source\.lang, publisher: source\.name, source_key: source\.key/, '글 lang = 매체 lang');
  assert.match(src, /lang=neq\.ko&title=not\.is\.null/, '제목 번역 대상에서 한국어 글 제외');
});

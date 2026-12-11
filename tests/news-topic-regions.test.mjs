// RC1(요청 #3680): 읽을 거리 주제 묶음(카테고리)을 정하는 곳은 카탈로그 한 곳(news-catalog.ts NEWS_PRESS_REGIONS·isNewsTopicRegion)이다.
// 새 카테고리(region)를 더해도 소급 수집 topic-all·주제 매체 보관 목록 검사·화면 묶음 목록에서 빠지지 않는지 본다(같은 종류 전수: 다른 곳에 region 목록을 다시 적지 않음).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as C from '../supabase/functions/_shared/news-catalog.ts';
import { TOPIC_REGIONS, topicSourceKeys, parseInput } from '../scripts/ops/news-backfill.mjs';
import { REGIONS as SCREEN_REGIONS } from '../app/news-clipping-model.mjs';
import { PRESS_REGION_LABEL } from '../app/now-model.mjs';

test('카탈로그가 주제 묶음 규칙을 한 곳에서 내보낸다(언론 묶음 셋이 아니면 주제 묶음)', () => {
  assert.equal(typeof C.isNewsTopicRegion, 'function', 'news-catalog.ts가 isNewsTopicRegion을 내보내야 한다');
  assert.deepEqual([...C.NEWS_PRESS_REGIONS].sort(), ['domestic', 'foreign', 'opinion']);
  assert.deepEqual([...C.NEWS_TOPIC_REGIONS], C.NEWS_REGIONS.filter(r => !['domestic', 'opinion', 'foreign'].includes(r)));
  for (const r of ['tech', 'football', 'life', 'culture', 'history']) assert.ok(C.NEWS_TOPIC_REGIONS.includes(r), r);
  // 아직 없는 새 카테고리 이름도 언론 묶음이 아니면 주제 묶음이다(다른 파일을 고치지 않아도 들어감).
  assert.equal(C.isNewsTopicRegion('game'), true);
  for (const bad of ['domestic', 'opinion', 'foreign', '', null, undefined, 3]) assert.equal(C.isNewsTopicRegion(bad), false, String(bad));
});

test('카탈로그의 모든 매체 region은 NEWS_REGIONS 안에 있다(새 region은 목록에 먼저 더해야 함)', () => {
  for (const s of C.NEWS_CATALOG) assert.ok(C.NEWS_REGIONS.includes(s.region), `${s.key}: ${s.region}`);
});

test('소급 topic-all = 카탈로그 주제 묶음 매체 전부(카탈로그 차례·중복 없음)', () => {
  assert.deepEqual([...TOPIC_REGIONS], [...C.NEWS_TOPIC_REGIONS]);
  const want = C.NEWS_CATALOG.filter(s => C.isNewsTopicRegion(s.region)).map(s => s.key);
  assert.deepEqual(topicSourceKeys(), want);
  assert.deepEqual(C.newsTopicKeys(), want);
  assert.deepEqual(parseInput({ source: 'topic-all', days: '30' }).sources, want);
  assert.ok(want.length >= 66);
});

test('새 카테고리 매체를 더하면 소급 topic-all에 저절로 들어간다(고친 곳 없이)', () => {
  const fake = [...C.NEWS_CATALOG, { key: 'news-fake-game', region: 'game' }, { key: 'news-fake-press', region: 'domestic' }];
  const keys = topicSourceKeys(fake);
  assert.ok(keys.includes('news-fake-game'), '새 region 매체가 소급 대상에서 빠졌다');
  assert.ok(!keys.includes('news-fake-press'));
  assert.equal(new Set(keys).size, keys.length);
});

test('화면 묶음 목록(매체 고르기·묶음 이름)이 서버 region을 모두 담는다(새 region을 화면에서 빠뜨리면 실패)', () => {
  assert.deepEqual(SCREEN_REGIONS.map(r => r.key).sort(), [...C.NEWS_REGIONS].sort());
  assert.deepEqual(Object.keys(PRESS_REGION_LABEL).sort(), [...C.NEWS_REGIONS].sort());
  const src = readFileSync(new URL('../app/now-model.mjs', import.meta.url), 'utf8');
  const m = src.match(/const PRESS_REGIONS = Object\.freeze\(\[([^\]]*)\]\)/);
  assert.ok(m, 'now-model.mjs PRESS_REGIONS');
  assert.deepEqual([...m[1].matchAll(/'([a-z]+)'/g)].map(x => x[1]).sort(), [...C.NEWS_REGIONS].sort());
});

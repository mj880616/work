// BLOG 주소 ①(docs/design/blog.md 6-4 ①, 요청 #3650): share-page-read가 받는 출처는 공유 화면·블로그 화면 셋뿐이다.
// 새 공유 주소(share.workonplus.com)는 앱(workonplus.com)과 다른 출처라야 한다 — 앱 출처는 이 함수 허용 목록에 넣지 않는다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {ALLOWED_ORIGINS} from '../supabase/functions/share-page-read/handler.ts';
import {SHARE_HOSTS, SHARE_NEW_HOST} from '../cloudflare/bokdoong-router.mjs';

test('share-page-read allows exactly the share hosts and the blog, never the app origin', () => {
  assert.deepEqual([...ALLOWED_ORIGINS].sort(), ['https://bokdoong.com', 'https://share.workonplus.com', 'https://work.bokdoong.com']);
  for (const app of ['https://workonplus.com', 'https://www.workonplus.com', 'https://nojoplus.com', 'https://desk.bokdoong.com']) {
    assert.equal(ALLOWED_ORIGINS.has(app), false, app);
  }
  for (const host of SHARE_HOSTS) assert.ok(ALLOWED_ORIGINS.has(`https://${host}`), host);
  assert.equal(SHARE_NEW_HOST, 'share.workonplus.com');
  assert.notEqual(SHARE_NEW_HOST, 'workonplus.com');
});

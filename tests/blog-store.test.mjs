import test from 'node:test';
import assert from 'node:assert/strict';
import {createBlogStore} from '../app/blog-store.js';

// BLOG ③: 앱 안 블로그 서버 길(owner RLS REST)을 메모리 표 위에서 돌린다. 운영 연결 없음.
const W = '71000000-0000-4000-8000-000000000001';
let seq = 0; // my-features.js는 사람·작업공간마다 답을 기억하므로 시험마다 다른 사람으로 만든다
function fake({features = ['blog']} = {}) {
  const userId = 'user-' + (++seq);
  const t = {app_blogs: [], app_blog_boards: [], app_blog_posts: [], app_share_pages: []};
  const calls = [];
  let n = 100;
  const hex = () => (++n).toString(16).padStart(10, '0');
  const uuid = () => `72000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const match = (row, qs) => [...qs.entries()].every(([k, v]) => {
    if (['select', 'order'].includes(k)) return true;
    if (v.startsWith('eq.')) return String(row[k]) === v.slice(3);
    if (v.startsWith('in.(')) return v.slice(4, -1).split(',').map(decodeURIComponent).includes(String(row[k]));
    return true;
  });
  const rt = {
    context: {read: () => ({workspace: {id: W}, user: {id: userId}})},
    session: {ensure: async () => true, read: () => ({access_token: 'tok'})},
    config: {url: 'https://example.supabase.co', key: 'k'},
    async api(path, {method = 'GET', body} = {}) {
      calls.push({method, path, body});
      if (path.startsWith('/rest/v1/rpc/app_my_features')) return features;
      const [, table, query = ''] = /^\/rest\/v1\/([a-z_]+)\??(.*)$/.exec(path);
      const rows = t[table], qs = new URLSearchParams(query);
      if (method === 'GET') {
        const got = rows.filter(r => match(r, qs)).map(r => ({...r}));
        const by = (qs.get('order') || '').split(',')[0].split('.')[0];
        if (by === 'sort') got.sort((a, b) => a.sort - b.sort);
        return got;
      }
      if (method === 'POST') {
        const row = {id: uuid(), ...body};
        if (table === 'app_blog_boards') row.public_key = hex();
        if (table === 'app_blog_posts') { row.public_key = hex(); row.published_at = '2026-12-05T10:00:00Z'; row.republished_at = null;
          if (rows.some(r => r.note_id === row.note_id)) throw Object.assign(new Error('duplicate'), {status: 409}); }
        rows.push(row);
        return [{...row}];
      }
      const hit = rows.filter(r => match(r, qs));
      if (method === 'PATCH') { for (const r of hit) Object.assign(r, body); return hit.map(r => ({...r})); }
      if (method === 'DELETE') {
        if (table === 'app_blog_boards' && hit.some(b => t.app_blog_posts.some(p => p.board_id === b.id))) throw Object.assign(new Error('fk'), {status: 409});
        t[table] = rows.filter(r => !hit.includes(r));
        return null;
      }
      throw new Error('unexpected ' + method + ' ' + path);
    }
  };
  return {t, calls, rt};
}
const note = {id: 'note-1', title: '오늘 글', raw_text: '본문', updated_at: '2026-12-05T09:00:00Z', attachments: [],
  doc: {v: 'ed1', doc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: '본문'}]}]}}};

function stubFetch() {
  const seen = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => { seen.push({url: String(url), init}); return {ok: true, json: async () => ({ok: true, removed: 0, failed: 0})}; };
  return {seen, restore: () => { globalThis.fetch = original; }};
}

test('운영자 기능 blog가 없으면 블로그 표를 읽지도 않는다(칸 없음)', async () => {
  const {rt, calls} = fake({features: ['calls']});
  const s = createBlogStore({rt});
  await s.load();
  assert.equal(s.available(), false);
  assert.ok(!calls.some(c => c.path.includes('app_blog')), '표 읽기 없음');
  await assert.rejects(() => s.publish(note, 'x'), e => e.code === 'off');
});
test('켜기 → 게시판 → 올리기 → 다시 게시 → 공개 끄기 (노트 원본은 건드리지 않음)', async () => {
  const f = fake(), s = createBlogStore({rt: f.rt}), net = stubFetch();
  try {
    await s.load();
    assert.equal(s.available(), true);
    assert.equal(s.enabled(), false);
    await assert.rejects(() => s.addBoard('일기'), e => e.code === 'off');
    await assert.rejects(() => s.enable('   '), e => e.code === 'name');
    await s.enable('내 블로그');
    assert.equal(s.enabled(), true);
    const boardId = await s.addBoard(' 일기 ');
    assert.equal(f.t.app_blog_boards[0].name, '일기');
    assert.equal(f.t.app_blog_boards[0].sort, 0);
    const second = await s.addBoard('생각');
    assert.equal(f.t.app_blog_boards[1].sort, 1);

    const r = await s.publish(note, boardId);
    assert.equal(r.failed, 0);
    assert.equal(f.t.app_blog_posts.length, 1);
    assert.deepEqual(Object.keys(f.calls.findLast(c => c.method === 'POST' && c.path.startsWith('/rest/v1/app_blog_posts')).body).sort(), ['board_id', 'note_id', 'page_id', 'workspace_id'], '짝 줄에는 이 네 칸만');
    const page = f.t.app_share_pages[0];
    assert.equal(page.status, 'published');
    assert.equal(page.title, '오늘 글');
    assert.equal(page.blocks[0].doc.doc.content[0].content[0].text, '본문');
    assert.equal(s.postsOf(boardId).length, 1);
    assert.equal(s.counts().find(b => b.id === boardId).count, 1);
    await assert.rejects(() => s.publish(note, boardId), e => e.code === 'already');
    await assert.rejects(() => s.deleteBoard(boardId), e => e.code === 'has_posts', '글이 있는 게시판은 삭제하지 않음');

    // 노트를 고친 뒤 [다시 게시]: 사본이 바뀌고 게시일은 그대로, 고친 시각이 생김
    const edited = {...note, title: '고친 제목', doc: {v: 'ed1', doc: {type: 'doc', content: [{type: 'paragraph', content: [{type: 'text', text: '바뀐 본문'}]}]}}};
    const before = f.t.app_blog_posts[0].published_at;
    await s.republish(edited);
    assert.equal(f.t.app_share_pages[0].title, '고친 제목');
    assert.equal(f.t.app_share_pages[0].blocks[0].doc.doc.content[0].content[0].text, '바뀐 본문');
    assert.equal(f.t.app_blog_posts[0].published_at, before);
    assert.ok(f.t.app_blog_posts[0].republished_at);

    // 게시판 옮기기: 다른 게시판 줄만 받음
    await s.moveFor(s.postFor(note.id), second);
    assert.equal(f.t.app_blog_posts[0].board_id, second);
    await assert.rejects(() => s.moveFor(s.postFor(note.id), 'nope'), e => e.code === 'board');

    // 공개 끄기: 사본을 먼저 비우고(받는 쪽이 바로 닫힘) 짝 줄·페이지·사진을 걷는다
    const mark = f.calls.length;
    await s.unpublish(note.id);
    const after = f.calls.slice(mark);
    const firstWrite = after.find(c => c.method !== 'GET');
    assert.equal(firstWrite.method, 'PATCH');
    assert.deepEqual([firstWrite.body.status, firstWrite.body.blocks], ['draft', []]);
    assert.equal(f.t.app_blog_posts.length, 0);
    assert.equal(f.t.app_share_pages.length, 0);
    assert.ok(net.seen.some(c => c.url.endsWith('/functions/v1/share-page-media')), '사진 정리 요청');
    assert.equal(s.postFor(note.id), null);
    // 비운 게시판은 삭제되고 노트는 다시 올릴 수 있음
    await s.deleteBoard(second);
    assert.equal(f.t.app_blog_boards.length, 1);
    const again = await s.publish(note, boardId);
    assert.equal(again.post.live, true);
  } finally { net.restore(); }
});
test('게시판 순서 옮기기: 위·아래 한 칸, 끝에서는 그대로', async () => {
  const f = fake(), s = createBlogStore({rt: f.rt});
  await s.load(); await s.enable('블로그');
  const a = await s.addBoard('가'), b = await s.addBoard('나'), c = await s.addBoard('다');
  await s.moveBoard(c, -1);
  assert.deepEqual(s.get().boards.map(x => x.name), ['가', '다', '나']);
  await s.moveBoard(a, -1);
  assert.deepEqual(s.get().boards.map(x => x.name), ['가', '다', '나']);
  await s.moveBoard(b, 1);
  assert.deepEqual(s.get().boards.map(x => x.name), ['가', '다', '나']);
  await s.moveBoard(a, 1);
  assert.deepEqual(s.get().boards.map(x => x.name), ['다', '가', '나']);
  await s.moveBoardTo(b, 0);
  assert.deepEqual(s.get().boards.map(x => x.name), ['나', '다', '가']);
  await s.moveBoardTo(b, 2);
  assert.deepEqual(s.get().boards.map(x => x.name), ['다', '가', '나']);
});
test('블로그 끄기·이름 수정은 블로그 줄 하나만 건드린다', async () => {
  const f = fake(), s = createBlogStore({rt: f.rt});
  await s.load(); await s.enable('처음'); await s.rename('바뀐 이름');
  assert.equal(f.t.app_blogs[0].title, '바뀐 이름');
  await s.disable();
  assert.equal(f.t.app_blogs[0].enabled, false);
  assert.equal(s.enabled(), false);
  await s.enable('무시되는 이름');
  assert.equal(f.t.app_blogs.length, 1);
  assert.equal(s.enabled(), true);
});
test('올리기가 중간에 실패하면 만들다 만 페이지를 걷는다(짝 줄 없음)', async () => {
  const f = fake(), s = createBlogStore({rt: f.rt}), net = stubFetch();
  try {
    await s.load(); await s.enable('블로그');
    const board = await s.addBoard('일기');
    const real = f.rt.api;
    f.rt.api = async (path, opts = {}) => { if (opts.method === 'POST' && path.startsWith('/rest/v1/app_blog_posts')) throw Object.assign(new Error('boom'), {status: 500}); return real(path, opts); };
    await assert.rejects(() => s.publish(note, board));
    assert.equal(f.t.app_share_pages.length, 0);
    assert.equal(f.t.app_blog_posts.length, 0);
  } finally { net.restore(); }
});

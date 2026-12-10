// BLOG ③(docs/design/blog.md 2·3절): 앱 안 블로그의 서버 읽기·쓰기 한 곳. 화면(blog-view.js)과 노트 ⋯(note-blog.js)이 같이 쓴다.
// 새 서버 길 없음: 모두 owner RLS REST(app_blogs · app_blog_boards · app_blog_posts · app_share_pages)다. 블로그 쓰기는 서버가 '내 작업공간 + 운영자 기능 blog'
// 둘 다일 때만 받는다(정책이 막음). 화면의 features 확인은 칸을 그릴지 정하는 데만 쓴다. 기기 저장 없음 — 모두 서버.
// 공개 글 = 게시 순간의 노트 사본(app_share_pages.blocks). [다시 게시]로만 사본이 바뀌고, [공개 끄기]는 사본을 비우고 사진까지 지운다(노트 원본은 그대로).
import {myFeaturesOrNull} from './my-features.js';
import {photoKey} from './note-publish-model.mjs';
import {createSharePhotos, shareIdOf} from './share-photos.js';
import {diaryPhotoUrl} from './diary-data.js';
import {cleanName, nextSort, joinPosts, postOfNote, boardCounts, livePosts, blogBlocks, keyedPhotos, pageTitleFor, notePhotoPlan, postUrl, BLOG_TITLE_MAX} from './blog-app-model.mjs';

const q = encodeURIComponent;
const fail = (code, message) => Object.assign(new Error(message), {code});

export function createBlogStore({rt = window.KPTURuntime} = {}) {
  let st = {ready: false, allowed: false, blog: null, boards: [], posts: []};
  const ws = () => { const id = rt.context.read()?.workspace?.id; if (!id) throw fail('no_workspace', '작업공간을 확인하지 못했어요.'); return id; };
  const api = (path, options = {}) => rt.api(path, {singleFlight: false, ...options});
  const one = (rows, message) => { if (!Array.isArray(rows) || rows.length !== 1) throw fail('write', message); return rows[0]; };

  async function load() {
    const features = await myFeaturesOrNull(rt);
    const allowed = Array.isArray(features) && features.includes('blog');
    if (!allowed) { st = {ready: Array.isArray(features), allowed: false, blog: null, boards: [], posts: []}; return st; }
    const w = q(ws());
    const [blogs, boards, posts] = await Promise.all([
      api(`/rest/v1/app_blogs?workspace_id=eq.${w}&select=id,title,intro,enabled,indexable`),
      api(`/rest/v1/app_blog_boards?workspace_id=eq.${w}&select=id,name,sort,public_key&order=sort.asc,created_at.asc`),
      api(`/rest/v1/app_blog_posts?workspace_id=eq.${w}&select=id,board_id,page_id,note_id,public_key,published_at,republished_at&order=published_at.desc`)
    ]);
    const ids = (Array.isArray(posts) ? posts : []).map(p => p?.page_id).filter(id => typeof id === 'string');
    // 휴지통에 든 페이지는 RLS가 숨긴다 → 그 글은 없는 것으로 본다.
    const pages = ids.length ? await api(`/rest/v1/app_share_pages?workspace_id=eq.${w}&id=in.(${ids.map(q).join(',')})&select=id,title,status`) : [];
    st = {ready: true, allowed: true, blog: Array.isArray(blogs) && blogs[0] ? blogs[0] : null,
      boards: Array.isArray(boards) ? boards : [], posts: joinPosts(posts, pages)};
    return st;
  }
  const get = () => st;
  const isReady = () => st.ready;
  const available = () => st.ready && st.allowed;
  const enabled = () => st.allowed && st.blog?.enabled === true;
  const postFor = noteId => postOfNote(st.posts, noteId);

  // ── 블로그 켜기·끄기
  async function enable(title) {
    const name = cleanName(title, BLOG_TITLE_MAX);
    if (!name) throw fail('name', '블로그 이름을 1~60자로 적어 주세요.');
    if (st.blog) one(await api(`/rest/v1/app_blogs?id=eq.${q(st.blog.id)}&workspace_id=eq.${q(ws())}&select=id`,
      {method: 'PATCH', prefer: 'return=representation', body: {enabled: true, updated_at: new Date().toISOString()}}), '블로그를 켜지 못했어요.');
    else one(await api('/rest/v1/app_blogs?select=id', {method: 'POST', prefer: 'return=representation', body: {workspace_id: ws(), title: name, enabled: true}}), '블로그를 켜지 못했어요.');
    return load();
  }
  async function disable() {
    if (!st.blog) return st;
    one(await api(`/rest/v1/app_blogs?id=eq.${q(st.blog.id)}&workspace_id=eq.${q(ws())}&select=id`,
      {method: 'PATCH', prefer: 'return=representation', body: {enabled: false, updated_at: new Date().toISOString()}}), '블로그를 끄지 못했어요.');
    return load();
  }
  async function rename(title) {
    const name = cleanName(title, BLOG_TITLE_MAX);
    if (!name || !st.blog) throw fail('name', '블로그 이름을 1~60자로 적어 주세요.');
    one(await api(`/rest/v1/app_blogs?id=eq.${q(st.blog.id)}&workspace_id=eq.${q(ws())}&select=id`,
      {method: 'PATCH', prefer: 'return=representation', body: {title: name, updated_at: new Date().toISOString()}}), '이름을 수정하지 못했어요.');
    return load();
  }

  // ── 게시판
  async function addBoard(name) {
    const n = cleanName(name);
    if (!n) throw fail('name', '게시판 이름을 1~40자로 적어 주세요.');
    if (!st.blog) throw fail('off', '블로그를 먼저 켜 주세요.');
    const rows = await api('/rest/v1/app_blog_boards?select=id', {method: 'POST', prefer: 'return=representation',
      body: {workspace_id: ws(), blog_id: st.blog.id, name: n, sort: nextSort(st.boards)}});
    const id = one(rows, '게시판을 만들지 못했어요.').id;
    await load();
    return id;
  }
  async function renameBoard(id, name) {
    const n = cleanName(name);
    if (!n) throw fail('name', '게시판 이름을 1~40자로 적어 주세요.');
    one(await api(`/rest/v1/app_blog_boards?id=eq.${q(id)}&workspace_id=eq.${q(ws())}&select=id`, {method: 'PATCH', prefer: 'return=representation', body: {name: n}}), '이름을 수정하지 못했어요.');
    return load();
  }
  // 순서 바꾸기: 위·아래 한 칸. 줄 번호를 0부터 다시 매겨 달라진 줄만 고친다.
  // 끌기(index = 끌고 있는 줄을 뺀 자리)와 키보드(dir ±1)가 같이 쓴다. 번호는 0부터 다시 매긴다.
  async function renumber(list) {
    for (const [sort, bid] of list.entries()) {
      const was = st.boards.find(b => b.id === bid);
      if (was && was.sort !== sort) one(await api(`/rest/v1/app_blog_boards?id=eq.${q(bid)}&workspace_id=eq.${q(ws())}&select=id`, {method: 'PATCH', prefer: 'return=representation', body: {sort}}), '순서를 옮기지 못했어요.');
    }
    return load();
  }
  async function moveBoardTo(id, index) {
    const list = st.boards.map(b => b.id).filter(x => x !== id);
    if (list.length === st.boards.length) return st;
    list.splice(Math.max(0, Math.min(list.length, index)), 0, id);
    return renumber(list);
  }
  async function moveBoard(id, dir) {
    const list = st.boards.map(b => b.id), i = list.indexOf(id), j = i + (dir < 0 ? -1 : 1);
    if (i < 0 || j < 0 || j >= list.length) return st;
    [list[i], list[j]] = [list[j], list[i]];
    return renumber(list);
  }
  // 글(내린 글 짝 포함)이 한 편이라도 있으면 지우지 않는다(데이터 보존). DB 외래키도 같은 일을 막는다.
  async function deleteBoard(id) {
    if (st.posts.some(p => p.boardId === id)) throw fail('has_posts', '글이 남아 있어요. 글을 내리거나 다른 게시판으로 옮긴 뒤 삭제할 수 있어요.');
    await api(`/rest/v1/app_blog_boards?id=eq.${q(id)}&workspace_id=eq.${q(ws())}`, {method: 'DELETE', prefer: 'return=minimal'});
    return load();
  }

  // ── 글
  async function pageBlocks(pageId) {
    const rows = await api(`/rest/v1/app_share_pages?id=eq.${q(pageId)}&workspace_id=eq.${q(ws())}&select=blocks`);
    return Array.isArray(rows) && rows.length === 1 ? rows[0].blocks : [];
  }
  // 노트 사진을 이 글 페이지 사진으로 올린다(위치 정보 없이 다시 그림 — share-photos.js). 이미 올린 사진(같은 지문)은 다시 올리지 않는다.
  // BLP2: onProgress(done, total) = 새로 올리는 사진 진행(이미 올린 사진은 세지 않음). 사진이 많을 때 화면이 알림 줄에 보여 준다.
  async function mirror(note, pageId, have, onProgress = null) {
    const photos = createSharePhotos({rt, getPageId: () => pageId});
    const map = new Map();
    const {srcs, over} = notePhotoPlan(note);
    let failed = over;
    const plan = [];
    for (const src of srcs) { const key = await photoKey(pageId, src); plan.push({src, key, id: have.get(key) || null}); }
    const total = plan.filter(p => !p.id).length;
    let done = 0;
    for (const p of plan) {
      let id = p.id;
      if (!id) {
        try {
          const blob = await (await fetch(await diaryPhotoUrl(note.id, p.src.slice(6), 'large', {rt}))).blob();
          id = shareIdOf((await photos.add(new File([blob], 'photo', {type: blob.type || 'image/jpeg'}))).src);
        } catch { id = null; }
        onProgress?.(++done, total);
      }
      if (id) map.set(p.src, {id, key: p.key}); else failed++;
    }
    return {map, failed, over, photos};
  }
  const setPage = (pageId, body) => api(`/rest/v1/app_share_pages?id=eq.${q(pageId)}&workspace_id=eq.${q(ws())}&select=id,status`,
    {method: 'PATCH', prefer: 'return=representation', body: {updated_at: new Date().toISOString(), ...body}});

  // 글 내리기의 몸통: 사본을 비워 받는 쪽이 바로 닫히게 한 뒤, 짝 줄 → 사진 → 페이지 순서로 걷는다.
  async function takeDown(post) {
    one(await setPage(post.pageId, {status: 'draft', blocks: []}), '공개를 끄지 못했어요.');
    await api(`/rest/v1/app_blog_posts?id=eq.${q(post.id)}&workspace_id=eq.${q(ws())}`, {method: 'DELETE', prefer: 'return=minimal'});
    await createSharePhotos({rt, getPageId: () => post.pageId}).prune(() => []);
    await api(`/rest/v1/app_share_pages?id=eq.${q(post.pageId)}&workspace_id=eq.${q(ws())}`, {method: 'DELETE', prefer: 'return=minimal'}).catch(() => {});
  }

  async function publish(note, boardId, {onProgress = null} = {}) {
    if (!enabled()) throw fail('off', '블로그가 꺼져 있어요. 블로그 화면에서 켜 주세요.');
    if (!st.boards.some(b => b.id === boardId)) throw fail('board', '게시판을 선택해 주세요.');
    const old = postFor(note.id);
    if (old && old.live) throw fail('already', '이미 블로그에 올라가 있어요. [다시 게시]를 써 주세요.');
    if (old) await takeDown(old); // 내려간 채 남은 옛 짝(사본은 이미 비어 있음)
    const w = ws();
    blogBlocks(note); // 너무 긴 글은 페이지를 만들기 전에 거른다
    const pageId = one(await api('/rest/v1/app_share_pages?select=id', {method: 'POST', prefer: 'return=representation',
      body: {workspace_id: w, title: pageTitleFor(note), blocks: [], status: 'published'}}), '올리지 못했어요.').id;
    try {
      const {map, failed, over, photos} = await mirror(note, pageId, new Map(), onProgress);
      const blocks = blogBlocks(note, map);
      one(await setPage(pageId, {blocks, title: pageTitleFor(note), status: 'published'}), '올리지 못했어요.');
      await api('/rest/v1/app_blog_posts?select=id', {method: 'POST', prefer: 'return=representation', body: {workspace_id: w, board_id: boardId, page_id: pageId, note_id: note.id}});
      await photos.prune(() => []);
      await load();
      return {failed, over, post: postFor(note.id)};
    } catch (e) {
      // 반쯤 만들어진 페이지는 거둔다(사본 비움 → 사진 정리 → 페이지 삭제). 공개 읽기는 짝 줄이 없으면 열리지 않는다.
      await setPage(pageId, {status: 'draft', blocks: []}).catch(() => {});
      await createSharePhotos({rt, getPageId: () => pageId}).prune(() => []).catch(() => {});
      await api(`/rest/v1/app_share_pages?id=eq.${q(pageId)}&workspace_id=eq.${q(w)}`, {method: 'DELETE', prefer: 'return=minimal'}).catch(() => {});
      throw e;
    }
  }
  async function republish(note, {onProgress = null} = {}) {
    const post = postFor(note.id);
    if (!post || !post.live) throw fail('none', '블로그에 올라간 글이 아니에요.');
    const have = keyedPhotos(await pageBlocks(post.pageId));
    const {map, failed, over, photos} = await mirror(note, post.pageId, have, onProgress);
    const blocks = blogBlocks(note, map);
    one(await setPage(post.pageId, {blocks, title: pageTitleFor(note), status: 'published'}), '다시 올리지 못했어요.');
    one(await api(`/rest/v1/app_blog_posts?id=eq.${q(post.id)}&workspace_id=eq.${q(ws())}&select=id`,
      {method: 'PATCH', prefer: 'return=representation', body: {republished_at: new Date().toISOString()}}), '다시 올리지 못했어요.');
    await photos.prune(() => []);
    await load();
    return {failed, over, post: postFor(note.id)};
  }
  async function unpublish(postOrNoteId) {
    const post = typeof postOrNoteId === 'string' ? postFor(postOrNoteId) : postOrNoteId;
    if (!post) return st;
    await takeDown(post);
    return load();
  }
  async function moveFor(post, boardId) {
    if (!st.boards.some(b => b.id === boardId)) throw fail('board', '게시판을 선택해 주세요.');
    one(await api(`/rest/v1/app_blog_posts?id=eq.${q(post.id)}&workspace_id=eq.${q(ws())}&select=id`,
      {method: 'PATCH', prefer: 'return=representation', body: {board_id: boardId}}), '옮기지 못했어요.');
    return load();
  }
  const counts = () => boardCounts(st.boards, st.posts);
  const postsOf = boardId => livePosts(st.posts, boardId);
  return {load, get, isReady, available, enabled, postFor, enable, disable, rename, addBoard, renameBoard, moveBoard, moveBoardTo, deleteBoard,
    publish, republish, unpublish, moveFor, counts, postsOf, urlOf: post => postUrl(post?.key)};
}

// 앱 하나에 하나: 화면(blog-view.js)과 노트 ⋯(note-blog.js)이 같은 상태를 본다.
let shared = null;
export function blogStore(rt = window.KPTURuntime) {
  if (!shared || shared.rt !== rt) shared = {rt, store: createBlogStore({rt})};
  return shared.store;
}
if (typeof window !== 'undefined') window.addEventListener?.('kptu:session-changed', () => { shared = null; });

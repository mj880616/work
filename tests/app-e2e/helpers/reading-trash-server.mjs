// TRASH-저장한글(이슈 #3636): 저장한 글 휴지통 서버 흉내(시험 전용). 서버 삭제 가로채기 흉내(toTrash — 지우기 요청을 받으면 줄을 휴지통으로)와
// app_trash_list / app_trash_restore / app_trash_purge 종류 'reading'. 다른 종류의 목록은 빈 목록, 그 밖은 기본 응답으로 넘긴다.
// s[key](살아 있는 줄, 기본 s.rows)·s.trash(휴지통 줄)·s.trashRpc(부른 기록)를 함께 쓴다. 글·주소는 모두 가짜.
const SB = 'https://xmlkxfjeagycwttklxjw.supabase.co';
const DELETED_AT = '2026-12-12T01:00:00Z';

// 지우기 요청 한 건: 살아 있는 줄이면 휴지통으로 옮긴다(돌려받는 줄은 없다).
// key: 살아 있는 줄 목록 이름(기본 rows).
export function toTrash(s, id, key = 'rows') {
  s.trash ||= [];
  const i = s[key].findIndex(r => r.id === id);
  if (i >= 0) s.trash.push({...s[key].splice(i, 1)[0], deleted_at: DELETED_AT});
}

export async function readingTrashRoutes(page, s, key = 'rows') {
  s.trash ||= []; s.trashRpc ||= [];
  await page.route(u => u.origin === SB && /^\/rest\/v1\/rpc\/app_trash_(list|restore|purge)$/.test(u.pathname), async route => {
    const fn = new URL(route.request().url()).pathname.split('/').pop(), body = route.request().postDataJSON() || {};
    s.trashRpc.push({fn, kind: body.p_kind, id: body.p_id});
    if (s.trashHold) await s.trashHold;
    if (fn === 'app_trash_list') {
      if (body.p_kind !== 'reading') return route.fulfill({json: []});
      return route.fulfill({json: s.trash.map(r => ({kind: 'reading', id: r.id, workspace_id: 'w', title: r.title || '', site: r.site || '', url: r.url, saved_at: r.saved_at, deleted_at: r.deleted_at}))});
    }
    const i = s.trash.findIndex(r => r.id === body.p_id);
    if (body.p_kind !== 'reading' || i < 0) return route.fulfill({status: 400, json: {code: 'P0002', message: 'TRASH_NOT_FOUND'}});
    const [row] = s.trash.splice(i, 1);
    if (fn === 'app_trash_restore') { const {deleted_at, ...back} = row; s[key].push(back); return route.fulfill({json: {ok: true, kind: 'reading', id: row.id, restored: 1}}); }
    return route.fulfill({json: {ok: true, kind: 'reading', id: row.id}});
  });
}

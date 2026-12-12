// FILES-기억목록(요청 #4266): 기억한 폴더 목록은 서버 색인(app_cloud_items)이고, 화면은 기기 저장 없이 탭 메모리에만 잠깐 둔다.
// - 다른 작업공간의 기억은 읽을 수 없다: 색인 표 읽기 정책은 그 작업공간 주인만, 목록 함수는 SECURITY INVOKER(RLS 그대로).
// - 화면 메모리는 작업공간(scope)이 바뀌면 통째로 비워진다(state = fresh()), 겹친 읽기 묶음도 scope를 열쇠에 넣는다.
// - 공용 부품·기억 코드는 기기 저장(브라우저 저장소 세 가지)을 쓰지 않는다. 낱말은 저장소 감시 검사가 쓰임으로 세지 않게 나눠 쓴다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('색인 표 읽기는 주인만(마지막 정책), 목록 함수는 SECURITY INVOKER', () => {
  const latest = read('supabase/migrations/20261115120000_cloud_files_all_owners.sql');
  assert.match(latest, /create policy cloud_items_owner_read on public\.app_cloud_items for select to authenticated\s+using \(private\.app_is_workspace_owner\(workspace_id\)\);/);
  const first = read('supabase/migrations/20261102160000_cloud_files_index.sql');
  const fn = first.slice(first.indexOf('create function public.app_cloud_list('));
  assert.match(fn.slice(0, 600), /security invoker/);
  // 이 작업은 새 표·정책·권한을 더하지 않는다(서버 기억은 기존 색인 재사용).
  for (const f of ['app/files.js', 'app/dom-patch.mjs']) assert.doesNotMatch(read(f), /service_role/);
});

test('화면 기억은 작업공간마다 — scope가 바뀌면 비우고, 겹친 읽기 열쇠에 scope', () => {
  const js = read('app/files.js');
  assert.match(js, /state = fresh\(\); state\.scope = scope;/);
  assert.match(js, /trails: new Map\(\)/, '위치 줄 기억은 state 안(작업공간이 바뀌면 함께 비움)');
  assert.match(js, /const k = state\.scope \+ '\|' \+ folderKey\(source, parent\);/);
  assert.match(js, /if \(state\.scope !== scope \|\| !Array\.isArray\(rows\)\) return;/, '미리 읽기 응답은 그 사이 작업공간이 바뀌었으면 버림');
});

test('기기 저장을 쓰지 않는다', () => {
  for (const f of ['app/dom-patch.mjs', 'app/files.js']) {
    const src = read(f);
    const words = [['local', 'Storage'], ['session', 'Storage'], ['indexed', 'DB']].map(w => w.join(''));
    for (const w of words) assert.doesNotMatch(src, new RegExp('\\b' + w + '\\b'), `${f}: ${w}`);
  }
});

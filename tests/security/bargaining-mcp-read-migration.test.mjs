// BARGAIN ⑤(20261216220000_bargaining_mcp_read, 요청 #4399): 파일만 보는 정적 시험. 실제 DB 시험은 tests/auth-handoff/bargaining-mcp-read-db.test.mjs.
// 지키는 것: 입구 도구 이름 ↔ DB 함수 ↔ 문지기 도구 이름 ↔ 기록 검사 ↔ L1 목록이 서로 같다, 읽기 함수는 INVOKER·입력에 작업공간·사용자 없음,
// 문지기 교체는 텔레그램 판 본문에서 두 이름·기능 확인만 더함, anon·PUBLIC·service_role 권한 없음, L1 목록에 표·도우미 없음.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {TOOLS} from '../../supabase/functions/mcp-read/core.mjs';
const read = p => readFileSync(new URL('../../' + p, import.meta.url), 'utf8');
const mig = read('supabase/migrations/20261216220000_bargaining_mcp_read.sql');
const tg = read('supabase/migrations/20261201153000_tg_archive.sql');
const code = mig.replace(/--.*$/gm, '');
const gateOf = sql => sql.slice(sql.indexOf('create or replace function private.app_mcp_gate(p_tool text)'), sql.indexOf('grant execute on function private.app_mcp_gate(text) to authenticated;'));

test('입구 도구 2개 ↔ DB 함수 ↔ 문지기·기록 이름이 같다', () => {
  const tools = TOOLS.filter(t => t.name.startsWith('bargaining_'));
  assert.deepEqual(tools.map(t => [t.name, t.dbName, t.rpc]), [
    ['bargaining_cases', 'web2_bargaining_cases', 'app_mcp_bargaining_cases'],
    ['bargaining_case_get', 'web2_bargaining_case_get', 'app_mcp_bargaining_case_get']]);
  for (const t of tools) {
    assert.match(code, new RegExp(`create function public\\.${t.rpc}\\(`));
    assert.match(code, new RegExp(`private\\.app_mcp_gate\\('${t.dbName}'\\)`));
    assert.equal(t.inputSchema.additionalProperties, false);
    for (const key of Object.keys(t.inputSchema.properties)) assert.doesNotMatch(key, /workspace|user/i);
  }
  assert.deepEqual(Object.keys(tools[0].inputSchema.properties), ['organization', 'year', 'kind', 'status', 'limit']);
  assert.match(code, /app_mcp_read_log_tool_check check \(tool in \([^)]*'web2_tg_get', 'web2_bargaining_cases', 'web2_bargaining_case_get'\)\)/);
});

test('문지기 교체: 텔레그램 판 본문 + 도구 이름 2개 + 기능 bargaining 확인뿐', () => {
  const before = gateOf(tg), after = gateOf(mig);
  const restored = after
    .replace("'web2_tg_search', 'web2_tg_get', 'web2_bargaining_cases', 'web2_bargaining_case_get') then", "'web2_tg_search', 'web2_tg_get') then")
    .replace(/  -- 4-2\(BARGAIN ⑤\)[\s\S]*?  end if;\n/, '');
  assert.equal(restored, before);
  assert.match(after, /app_workspace_has_feature\(v_ws, 'bargaining'\)/);
  // 되돌리기 파일은 텔레그램 판 문지기 본문을 그대로 담는다.
  assert.ok(read('docs/20261216220000_bargaining_mcp_read.rollback.sql').includes(before));
});

test('읽기 함수·도우미는 INVOKER, 권한은 authenticated만, 표·정책 변경 없음', () => {
  for (const m of code.matchAll(/create function (public|private)\.(app_mcp_bargain\w*)\(([^)]*)\)[\s\S]*?\n\$\$;/g)) {
    assert.match(m[0], /security invoker/, m[2]);
    assert.match(m[0], /set search_path = ''/, m[2]);
    assert.doesNotMatch(m[3], /workspace|user/i, m[2]);
  }
  for (const g of code.match(/^grant [^;]*;/gim)) assert.match(g, / to authenticated;$/);
  assert.doesNotMatch(code, /\bto (anon|public|service_role)\b|create table|create policy|drop policy|alter table public\.app_bargaining|rtw_/i);
});

test('L1 목록: 앞 판 22개 + 두 RPC만, 교섭 건 표·도우미는 목록 밖', () => {
  const apply = read('docs/ops/mcp-claude-bargain-guard.apply.sql');
  const list = apply.match(/\^\/rpc\/app_mcp_\(([^)]*)\)\$/)[1].split('|');
  assert.equal(list.length, 24);
  assert.deepEqual(list.slice(-4), ['tg_search', 'tg_get', 'bargaining_cases', 'bargaining_case_get']);
  assert.ok(!list.some(x => /bargain_row|bargain_code/.test(x)));
  assert.match(read('docs/ops/mcp-claude-bargain-guard.rollback.sql'), /\|tg_search\|tg_get\)\$/);
});

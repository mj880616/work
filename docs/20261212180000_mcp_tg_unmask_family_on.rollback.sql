begin;
-- 20261212180000_mcp_tg_unmask_family_on의 짝 되돌리기(SQL Editor·폰 경로 C 전용: 함수 원문 되돌리기·자료 UPDATE라 승인형 workflow rollback 모드 대상 아님). 새 쿼리 창(+)에서 실행한다.
-- 되돌리는 것: ① 가림 도우미 private.app_mcp_tg_mask를 앞 원문(20261201153000, 주민등록번호·카드·계좌 모양 → ******) 그대로 다시 만든다.
--   ② 이번에 켠 가족 방 읽기 스위치만 끈다: 표시 시각(updated_at = 2026-12-12 17:04 KST)을 가진, 가족 기능 허용 작업공간의 켜진 줄.
--      적용 전에 이미 켜져 있던 줄은 표시 시각이 없어 그대로 둔다. 줄 id·작업공간 id는 어디에도 적지 않는다(조건으로만 고름).
--   ③ 기록 1행을 지운다.
-- 되돌리지 못하는 것: 바꾼 줄의 앞 updated_at 값(되돌린 시각으로 바뀐다 — 화면·Edge·DB 함수 어디서도 읽지 않는 칸. 표시 시각을 지워 다시 적용할 수 있게 한다).
--   적용 뒤 사용자가 화면에서 이 스위치를 껐다 다시 켰다면(화면은 updated_at을 고치지 않음) 그 줄도 꺼진다 — 필요하면 화면에서 다시 켠다.
--   승인형 workflow apply가 만든 백업(ops_backup)에 적용 전 설정 표 전체가 있다(대조가 필요할 때만, 개수로).
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations where version = '20261212180000' and name = 'mcp_tg_unmask_family_on') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_tg_mask(text)') and not prosecdef and md5(prosrc) = 'a53af4c79d982d47217ac773aba16908') <> 1 then
    raise exception 'MCP_TG_UNMASK_ROLLBACK_BLOCKED: migration record or function differs';
  end if;
end
$$;

update public.app_mcp_settings s
   set area_family = false,
       updated_at = now()
 where s.area_family is true
   and s.updated_at = timestamptz '2026-12-12 17:04:00+09'
   and exists (select 1 from public.app_operator_features f where f.workspace_id = s.workspace_id and f.feature = 'family');

create or replace function private.app_mcp_tg_mask(p_text text)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $$
declare
  v text := p_text;
  m text;
begin
  if v is null or v !~ '[0-9]' then
    return v;
  end if;
  v := pg_catalog.regexp_replace(v, '(?<![0-9])[0-9]{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12][0-9]|3[01])[ -]?[1-8][0-9]{6}(?![0-9])', '******', 'g');
  v := pg_catalog.regexp_replace(v, '(?<![0-9])[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{3,4}(?![0-9])', '******', 'g');
  v := pg_catalog.regexp_replace(v, '(?<![0-9])[0-9]{12,19}(?![0-9])', '******', 'g');
  for m in
    select x[1] from pg_catalog.regexp_matches(v, '(?<![0-9+-])([0-9]{2,6}(?:-[0-9]{2,7}){2,3})(?![0-9-])', 'g') as x
  loop
    if m !~ '^0[0-9]{1,2}-[0-9]{3,4}-[0-9]{4}$' and m !~ '^82-1[0-9]-[0-9]{3,4}-[0-9]{4}$'
       and pg_catalog.char_length(pg_catalog.regexp_replace(m, '[^0-9]', '', 'g')) between 10 and 16 then
      v := pg_catalog.replace(v, m, '******');
    end if;
  end loop;
  return v;
end
$$;
revoke all on function private.app_mcp_tg_mask(text) from public, anon, service_role;
grant execute on function private.app_mcp_tg_mask(text) to authenticated;

delete from supabase_migrations.schema_migrations where version = '20261212180000' and name = 'mcp_tg_unmask_family_on';
commit;

begin;
-- MCX 가림풀기(사용자 결정 2026-12-12 17:04 "풀어 / 켜 그냥", #4241 다음 PR). 설계 docs/design/mcp-claude-write.md 13.8절.
-- 무엇:
--  ① 텔레그램 가림 풀기: Claude 연결 텔레그램 읽기(app_mcp_tg_search·app_mcp_tg_get)가 발췌·본문·첨부 이름·문서 글자에서
--     주민등록번호·카드·계좌 모양 숫자를 ****** 로 바꾸던 도우미 private.app_mcp_tg_mask를 '받은 글 그대로 돌려줌'으로 다시 만든다
--     (같은 이름·인자·INVOKER·search_path·실행권 authenticated만). 부르는 읽기 함수 넷은 그대로라 손대지 않는다.
--     사실: 가림은 Claude로 내보낼 때(읽기 함수 안)에서만 일어났고, 수집 표(app_tg_archive_*)에는 원문 그대로 저장되어 있다(20261201153000 머리글·수집 길에 가림 없음).
--  ② 가족 방 읽기 스위치 켜기(데이터 한 번 정리 — 화면 버튼 없음, AGENTS.md 4절): 이미 있는 설정 행(app_mcp_settings) 중
--     가족 기능이 서버 허용 표로 열린 작업공간(app_operator_features feature='family', 주인 한 명)의 area_family가 꺼져 있으면 켠다.
--     기준은 private.app_workspace_has_feature와 같은 허용 표 줄이다(그 함수는 로그인한 주인 확인(auth.uid)을 함께 해서 migration 안에서는 쓸 수 없다).
--     바꾼 줄은 updated_at을 표시 시각(2026-12-12 17:04 KST)으로 맞춘다 — 되돌리기가 '이번에 켠 줄'만 고르는 표시(줄 id·작업공간 id는 어디에도 적지 않음).
--     updated_at은 화면·Edge·DB 함수 어디서도 읽지 않는 칸이다(사실, 전수 검색).
-- 그대로: 표·정책·권한·문지기·잠금(앱 잠금·영역 스위치·운영자 기능 확인)·수집 원문. 가족 기능이 없는 작업공간·이미 켠 줄·새 설정 행 기본값(#4241에서 켜짐)은 바꾸지 않는다.
-- 안 하는 것: 서버 AI(ai-assist)·앱 화면의 가림은 이 범위가 아니다. rtw_* 없음.
-- 안전: 가림 도우미 원문 해시가 저장소 원문과 다르면 멈춘다. 표시 시각을 이미 가진 줄이 있으면 멈춘다(되돌리기가 남의 줄을 고르지 않게).
-- 짝: docs/20261212180000_mcp_tg_unmask_family_on.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261212180000')
     or (select count(*) from supabase_migrations.schema_migrations where version = '20261201153000' and name = 'tg_archive') <> 1
     or (select count(*) from pg_proc where oid = to_regprocedure('private.app_mcp_tg_mask(text)') and not prosecdef and md5(prosrc) = '41d7b1c022bfc6e5c275540b49088039') <> 1
     or (select count(*) from pg_attribute where attrelid = to_regclass('public.app_mcp_settings') and attname in ('area_family', 'updated_at', 'workspace_id') and not attisdropped) <> 3
     or to_regclass('public.app_operator_features') is null
     or exists (select 1 from public.app_mcp_settings s where s.updated_at = timestamptz '2026-12-12 17:04:00+09') then
    raise exception 'MCP_TG_UNMASK_PREREQUISITE_CHANGED: schema differs; stop';
  end if;
end
$$;

-- ① 텔레그램 가림 풀기(사용자 결정 2026-12-12 17:04 "풀어"): 받은 글 그대로 돌려준다 -----------------------------------------------
create or replace function private.app_mcp_tg_mask(p_text text)
returns text
language plpgsql
immutable
security invoker
set search_path = ''
as $$
begin
  return p_text;
end
$$;
revoke all on function private.app_mcp_tg_mask(text) from public, anon, service_role;
grant execute on function private.app_mcp_tg_mask(text) to authenticated;

-- ② 가족 방 읽기 스위치 켜기(사용자 결정 2026-12-12 17:04 "켜 그냥"): 가족 기능 허용 작업공간의 기존 설정 행만 -------------------------
update public.app_mcp_settings s
   set area_family = true,
       updated_at = timestamptz '2026-12-12 17:04:00+09'
 where s.area_family is false
   and exists (select 1 from public.app_operator_features f where f.workspace_id = s.workspace_id and f.feature = 'family')
   and (select count(*) from public.app_workspace_members m where m.workspace_id = s.workspace_id and m.role = 'owner') = 1;

do $$
begin
  if exists (select 1 from public.app_mcp_settings s
              where s.area_family is false
                and exists (select 1 from public.app_operator_features f where f.workspace_id = s.workspace_id and f.feature = 'family')
                and (select count(*) from public.app_workspace_members m where m.workspace_id = s.workspace_id and m.role = 'owner') = 1)
     or exists (select 1 from public.app_mcp_settings s
                 where s.updated_at = timestamptz '2026-12-12 17:04:00+09'
                   and not exists (select 1 from public.app_operator_features f where f.workspace_id = s.workspace_id and f.feature = 'family')) then
    raise exception 'MCP_TG_UNMASK_FAMILY_CHECK_FAILED: stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261212180000', 'mcp_tg_unmask_family_on', array['MCX unmask (user decision 2026-12-12 17:04): private.app_mcp_tg_mask returns its input unchanged (same name, arguments, invoker, search_path and grants), so Claude telegram reads give the stored text as is; existing app_mcp_settings rows of workspaces with the family operator feature and exactly one owner get area_family true and updated_at set to the marker time 2026-12-12 17:04 KST that the rollback uses; no table, policy or grant change']);
commit;

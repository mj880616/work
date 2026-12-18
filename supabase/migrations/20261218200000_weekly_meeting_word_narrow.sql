begin;
-- WEEKWORD-집행위좁히기(요청 #4731, 사용자 결정 2026-12-18): 주간 보고에서 늘 빼는 말 '*집행위*'가 너무 넓어 내부 회의가 아닌
-- 협의체의 집행위원회까지 빠진다. 운영자 프로필 한 행의 그 한 항목만 '*본부집행위*'로 바꾼다. 데이터 한 번 정리(AGENTS.md 4절 — 화면 버튼 없음).
-- 적용은 커맨드센터가 docs/ops-db-workflow.md "승인 한 번 흐름"으로만 한다.
-- 무엇: app_profiles.weekly_hidden_meeting_kinds(20261117190000) 안에서 그 자리 그대로 한 항목만 바꾼다. 순서·다른 항목·다른 행은 그대로.
-- 안전: '*집행위*'를 가진 행이 정확히 1이 아니거나, 그 행이 운영자(허용 표 calls 작업공간 owner, 20261117190000과 같은 근거)가 아니거나,
--   '*본부집행위*'가 이미 있으면 멈춘다. 목록 값은 어디에도 출력하지 않는다.
-- 권한: grant·revoke·정책·RLS·함수·트리거·칸·기본값·검사 변경 없음.
-- 짝: docs/20261218200000_weekly_meeting_word_narrow.{precheck,snapshot,postcheck,rollback}.sql, .summary.md
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_profiles in share row exclusive mode;

do $$
begin
  if exists (select 1 from supabase_migrations.schema_migrations where version = '20261218200000')
     or (select count(*) from supabase_migrations.schema_migrations
         where version = '20261117190000' and name = 'weekly_meeting_words') <> 1
     -- 권한 경계 그대로: RLS 켜짐, anon·PUBLIC 표 권한 없음, 정책 두 개.
     or exists (select 1 from pg_class where oid = 'public.app_profiles'::regclass and not relrowsecurity)
     or exists (select 1 from pg_class where oid = 'public.app_profiles'::regclass and relacl::text ~ '(^|[{,])(anon)?=')
     or (select count(*) from pg_policy where polrelid = 'public.app_profiles'::regclass) <> 2
     -- 바꿀 행은 전체에서 정확히 1행이고, 그 행은 운영자 행이며 그 항목이 한 번만 있다. 새 항목은 아직 없다.
     or (select count(*) from public.app_profiles p where '*집행위*' = any (p.weekly_hidden_meeting_kinds)) <> 1
     or (select count(*) from public.app_profiles p
         where cardinality(array_positions(p.weekly_hidden_meeting_kinds, '*집행위*')) = 1
           and p.user_id in (select m.user_id from public.app_workspace_members m where m.role = 'owner' and m.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'calls'))) <> 1
     or (select count(*) from public.app_profiles p where '*본부집행위*' = any (p.weekly_hidden_meeting_kinds)) <> 0 then
    raise exception 'WEEKLY_MEETING_WORD_NARROW_PREREQUISITE_CHANGED; stop';
  end if;
end
$$;

update public.app_profiles
   set weekly_hidden_meeting_kinds = array_replace(weekly_hidden_meeting_kinds, '*집행위*', '*본부집행위*')
 where '*집행위*' = any (weekly_hidden_meeting_kinds)
   and user_id in (select m.user_id from public.app_workspace_members m where m.role = 'owner' and m.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'calls'));

-- 사후 확인: 옛 항목은 없고 새 항목은 운영자 1행에만 한 번 있다. 다르면 전체 취소.
do $$
begin
  if (select count(*) from public.app_profiles p where '*집행위*' = any (p.weekly_hidden_meeting_kinds)) <> 0
     or (select count(*) from public.app_profiles p where '*본부집행위*' = any (p.weekly_hidden_meeting_kinds)) <> 1
     or (select count(*) from public.app_profiles p
         where cardinality(array_positions(p.weekly_hidden_meeting_kinds, '*본부집행위*')) = 1
           and p.user_id in (select m.user_id from public.app_workspace_members m where m.role = 'owner' and m.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'calls'))) <> 1 then
    raise exception 'WEEKLY_MEETING_WORD_NARROW_POSTCHECK_FAILED; stop';
  end if;
end
$$;

insert into supabase_migrations.schema_migrations (version, name, statements)
values ('20261218200000', 'weekly_meeting_word_narrow', array['WEEKWORD one-time data fix (user decision 2026-12-18): in the single operator profile (calls owner) the weekly_hidden_meeting_kinds word entry for executive committees is narrowed to the headquarters one, in place; order, other entries and other rows unchanged; no grants, policies, columns, defaults or checks changed']);
commit;

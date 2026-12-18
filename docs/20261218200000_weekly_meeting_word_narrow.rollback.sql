begin;
-- 20261218200000_weekly_meeting_word_narrow의 짝 되돌리기(SQL Editor 새 창 전용 — 프로필 값을 고치는 update가 있어 승인형 workflow rollback 모드는 받지 않는다).
-- 운영자 프로필 한 행의 '*본부집행위*' 한 항목만 그 자리에서 '*집행위*'로 되돌리고 이번 기록 1행만 지운다. 순서·다른 항목·다른 행·권한은 그대로.
-- 적용 뒤 목록이 달라져 그 항목이 정확히 1행에 한 번이 아니거나 옛 항목이 이미 있으면 멈춘다.
set local lock_timeout = '5s';
set local statement_timeout = '60s';
lock table public.app_profiles in share row exclusive mode;

do $$
begin
  if (select count(*) from supabase_migrations.schema_migrations
      where version = '20261218200000' and name = 'weekly_meeting_word_narrow') <> 1
     or (select count(*) from public.app_profiles p where '*본부집행위*' = any (p.weekly_hidden_meeting_kinds)) <> 1
     or (select count(*) from public.app_profiles p
         where cardinality(array_positions(p.weekly_hidden_meeting_kinds, '*본부집행위*')) = 1
           and p.user_id in (select m.user_id from public.app_workspace_members m where m.role = 'owner' and m.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'calls'))) <> 1
     or (select count(*) from public.app_profiles p where '*집행위*' = any (p.weekly_hidden_meeting_kinds)) <> 0 then
    raise exception 'WEEKLY_MEETING_WORD_NARROW_ROLLBACK_BLOCKED; stop';
  end if;
end
$$;

update public.app_profiles
   set weekly_hidden_meeting_kinds = array_replace(weekly_hidden_meeting_kinds, '*본부집행위*', '*집행위*')
 where '*본부집행위*' = any (weekly_hidden_meeting_kinds)
   and user_id in (select m.user_id from public.app_workspace_members m where m.role = 'owner' and m.workspace_id in (select f.workspace_id from public.app_operator_features f where f.feature = 'calls'));

delete from supabase_migrations.schema_migrations
  where version = '20261218200000' and name = 'weekly_meeting_word_narrow';
commit;

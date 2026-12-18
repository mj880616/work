-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예.
-- expect: new migration absent = 예
-- expect: new functions absent = 예
-- expect: mcp read migration applied = 예
-- expect: helper functions present = 예
-- expect: read columns present = 예
-- expect: authenticated can select read tables = 예
-- expect: feature lock table closed to api roles = 예
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261216210000') then '예' else '아니오' end as value
union all select 'new functions absent',case when to_regprocedure('public.app_day_lines(date,text[])') is null and to_regprocedure('private.app_day_lines_scope()') is null then '예' else '아니오' end
union all select 'mcp read migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261120090000' and name='mcp_claude_read')=1 then '예' else '아니오' end
union all select 'helper functions present',case when to_regprocedure('private.app_mcp_clip(text,integer)') is not null and to_regprocedure('private.app_mcp_note_locks()') is not null
  and to_regprocedure('private.app_workspace_has_feature(uuid,text)') is not null and to_regprocedure('private.app_is_workspace_owner(uuid)') is not null
  and has_function_privilege('authenticated','private.app_mcp_clip(text,integer)','execute') and has_function_privilege('authenticated','private.app_mcp_note_locks()','execute')
  and has_function_privilege('authenticated','private.app_workspace_has_feature(uuid,text)','execute') and has_function_privilege('authenticated','private.app_is_workspace_owner(uuid)','execute') then '예' else '아니오' end
union all select 'read columns present',case when (select count(*) from pg_attribute a join (values
   ('public.app_notes','workspace_id'),('public.app_notes','kind'),('public.app_notes','journal_day'),('public.app_notes','raw_text'),('public.app_notes','attachments'),('public.app_notes','title'),('public.app_notes','occurred_at'),('public.app_notes','deleted_at'),('public.app_notes','metadata'),('public.app_notes','record_kind'),
   ('public.app_ledger_records','workspace_id'),('public.app_ledger_records','kind'),('public.app_ledger_records','title'),('public.app_ledger_records','summary'),('public.app_ledger_records','sensitivity'),('public.app_ledger_records','validity'),('public.app_ledger_records','date_start'),('public.app_ledger_records','date_end'),('public.app_ledger_records','date_precision'),
   ('public.app_business_records','workspace_id'),('public.app_business_records','space_id'),('public.app_business_records','day'),('public.app_business_records','end_day'),('public.app_business_records','body'),('public.app_business_records','deleted_at'),
   ('public.app_spaces','name'),('public.app_spaces','deleted_at'),
   ('public.app_suborganization_updates','organization_id'),('public.app_suborganization_updates','occurred_at'),('public.app_suborganization_updates','end_day'),('public.app_suborganization_updates','day_none'),('public.app_suborganization_updates','one_line'),('public.app_suborganization_updates','raw_text'),('public.app_suborganization_updates','deleted_at'),
   ('public.app_suborganizations','name'),('public.app_suborganizations','deleted_at'),
   ('public.app_meetings','meeting_at'),('public.app_meetings','title'),('public.app_meetings','activity_kind'),('public.app_meetings','deleted_at'),
   ('public.app_feed_items','source'),('public.app_feed_items','day'),('public.app_feed_items','occurred_at'),('public.app_feed_items','room_key'),('public.app_feed_items','room_label'),('public.app_feed_items','title'),('public.app_feed_items','summary'),('public.app_feed_items','hidden_at'),('public.app_feed_items','pinned_at'),
   ('public.app_call_personal','kind'),('public.app_call_personal','day'),('public.app_call_personal','occurred_at'),('public.app_call_personal','title'),('public.app_call_personal','summary'),('public.app_call_personal','hidden_at'),
   ('public.app_call_edits','call_id'),('public.app_call_edits','vals'),
   ('public.app_journal_memorable','feed_item_id'),('public.app_journal_memorable','status'),('public.app_journal_memorable','line'),('public.app_journal_memorable','final_line'),
   ('public.app_feature_locks','user_id'),('public.app_feature_locks','features'),
   ('public.app_workspace_members','user_id'),('public.app_workspace_members','role'),('public.app_workspace_members','workspace_id')
  ) v(t,c) on a.attrelid=to_regclass(v.t) and a.attname=v.c and not a.attisdropped)=66 then '예' else '아니오' end
union all select 'authenticated can select read tables',case when (select bool_and(has_table_privilege('authenticated',t,'select')) from unnest(array['public.app_notes','public.app_ledger_records','public.app_business_records','public.app_spaces','public.app_suborganization_updates','public.app_suborganizations','public.app_meetings','public.app_feed_items','public.app_call_personal','public.app_call_edits','public.app_journal_memorable']) t) then '예' else '아니오' end
union all select 'feature lock table closed to api roles',case when not has_table_privilege('authenticated','public.app_feature_locks','select') and not has_table_privilege('anon','public.app_feature_locks','select') then '예' else '아니오' end;

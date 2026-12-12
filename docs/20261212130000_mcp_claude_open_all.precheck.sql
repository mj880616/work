-- SELECT only. Run before dry-run/apply (approved DB workflow or SQL Editor, phone path C). pg_catalog·migration 기록만 읽는다(앱 표 줄·행 수·이름·본문 없음).
-- 적용 전 기대: 예/아니오 항목은 모두 예. 권한 항목은 사후 확인과 비교용으로 값만 남긴다(기록).
-- expect: new migration absent = 예
-- expect: record get attachments migration applied = 예
-- expect: app_mcp_write matches repository = 예
-- expect: app_mcp_write_gate matches repository = 예
-- expect: app_mcp_w_note_blocked matches repository = 예
-- expect: app_mcp_notes_search matches repository = 예
-- expect: app_mcp_basket_search matches repository = 예
-- expect: app_mcp_basket_get matches repository = 예
-- expect: app_mcp_ledger_get matches repository = 예
-- expect: ledger_search old version matches repository = 예
-- expect: new functions absent = 예
-- expect: call edit function present = 예
-- expect: call edits and family table columns present = 예
-- expect: write log checks present = 예
-- expect: write function grants = 기록
select 'new migration absent' as item,case when not exists(select 1 from supabase_migrations.schema_migrations where version='20261212130000') then '예' else '아니오' end as value
union all select 'record get attachments migration applied',case when (select count(*) from supabase_migrations.schema_migrations where version='20261210180000' and name='mcp_record_get_attachments')=1 then '예' else '아니오' end
union all select 'app_mcp_write matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)') and not prosecdef and md5(prosrc)='4be521f3f734767ad2f92491f42029ba')=1 then '예' else '아니오' end
union all select 'app_mcp_write_gate matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_write_gate(text)') and prosecdef and md5(prosrc)='90e5f73d73300b9d7fb80056625bc764')=1 then '예' else '아니오' end
union all select 'app_mcp_w_note_blocked matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('private.app_mcp_w_note_blocked(jsonb,boolean,jsonb)') and not prosecdef and md5(prosrc)='4cd914063d50d8d0babc9961b046684a')=1 then '예' else '아니오' end
union all select 'app_mcp_notes_search matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_notes_search(text,text,integer)') and not prosecdef and md5(prosrc)='35e80026a42656246718892a623ee2c0')=1 then '예' else '아니오' end
union all select 'app_mcp_basket_search matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_basket_search(text,date,date,integer)') and not prosecdef and md5(prosrc)='e1a7a702d45ae798c25a0eb894943837')=1 then '예' else '아니오' end
union all select 'app_mcp_basket_get matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_basket_get(text,integer)') and not prosecdef and md5(prosrc)='421c1cb311ff01230895616a275baa6c')=1 then '예' else '아니오' end
union all select 'app_mcp_ledger_get matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_ledger_get(text)') and not prosecdef and md5(prosrc)='65403c4b6bd881ce299a511da1a39412')=1 then '예' else '아니오' end
union all select 'ledger_search old version matches repository',case when (select count(*) from pg_proc where oid=to_regprocedure('public.app_mcp_ledger_search(text,text,text,date,date,integer)') and not prosecdef and md5(prosrc)='c3e5af296ae33dbecfdc767987145cdd')=1 then '예' else '아니오' end
union all select 'new functions absent',case when to_regprocedure('private.app_mcp_write_ext_tools()') is null and to_regprocedure('private.app_mcp_w_keys(jsonb,text[])') is null and to_regprocedure('private.app_mcp_w_pick(jsonb,text,text[])') is null and to_regprocedure('private.app_mcp_w_area_open(text)') is null and to_regprocedure('private.app_mcp_w_ledger_shape(uuid)') is null and to_regprocedure('private.app_mcp_w_ledger_pick(uuid,text,text)') is null and to_regprocedure('private.app_mcp_w_ledger_fields(jsonb,text)') is null and to_regprocedure('private.app_mcp_w_ledger_add(jsonb)') is null and to_regprocedure('private.app_mcp_w_ledger_supersede(jsonb)') is null and to_regprocedure('private.app_mcp_w_call_edit(jsonb)') is null and to_regprocedure('private.app_mcp_w_family_line_set(jsonb)') is null and to_regprocedure('private.app_mcp_w_record_get_more(uuid,text,jsonb,integer)') is null and to_regprocedure('private.app_mcp_write_ext(text,jsonb)') is null and to_regprocedure('public.app_mcp_write_undo_ext(uuid)') is null and to_regprocedure('public.app_mcp_ledger_search(text,text,text,text,date,date,boolean,integer)') is null then '예' else '아니오' end
union all select 'call edit function present',case when to_regprocedure('public.app_call_edit(uuid,jsonb)') is not null then '예' else '아니오' end
union all select 'call edits and family table columns present',case when (select count(*) from pg_attribute where attrelid=to_regclass('public.app_call_edits') and attname in ('vals','updated_at','workspace_id') and not attisdropped)=3 and (select count(*) from pg_attribute where attrelid=to_regclass('public.app_family_notes') and attname in ('status','decided_at','updated_at','workspace_id') and not attisdropped)=4 then '예' else '아니오' end
union all select 'write log checks present',case when (select count(*) from pg_constraint where conrelid=to_regclass('public.app_mcp_write_log') and conname in ('app_mcp_write_log_tool_check','app_mcp_write_log_kind_check','app_mcp_write_log_action_check'))=3 then '예' else '아니오' end
union all select 'write function grants',(select coalesce(proacl::text,'default') from pg_proc where oid=to_regprocedure('public.app_mcp_write(text,jsonb)'));

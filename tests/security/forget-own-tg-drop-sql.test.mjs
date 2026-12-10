import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// FGS2 FORGET-내말빼기: 이미 만들어진 줄 옮기기 migration이 서버 판정(tg-raw.ts)과 같은 줄 모양을 쓰고,
// 지우지 않고 '무시' 상태로만 옮기며, 되돌리기가 같은 표시 시각의 줄만 되돌리는지 본다.
const read=(p)=>readFileSync(new URL(`../../${p}`,import.meta.url),'utf8');
const sql=read('supabase/migrations/20261210120000_forget_own_tg_drop.sql');
const back=read('docs/20261210120000_forget_own_tg_drop.rollback.sql');
const raw=read('supabase/functions/ai-assist/tg-raw.ts');
const MARK="timestamptz '2026-12-10 12:00:00+09'";

test('FGS2 migration: 처리 전 텔레그램 줄만 무시로 옮기고 지우지 않는다(표·권한 변경 없음)',()=>{
  assert.ok(raw.includes('const LINE = /^(\\d{2}:\\d{2}) ([A-Z]{1,3})( \\(전달\\))?: ?(.*)$/;'),'서버 줄 모양 그대로');
  assert.ok(sql.includes("'^\\d{2}:\\d{2} ([A-Z]{1,3})(?: \\(전달\\))?:', 'gn'"),'migration도 같은 줄 모양');
  assert.match(sql,/set status = 'dropped', drop_reason = '기타', decided_at = timestamptz '2026-12-10 12:00:00\+09'/);
  assert.match(sql,/where m\.status = 'suggested' and m\.source = 'telegram'/);
  assert.match(sql,/set status = 'dismissed', decided_at = timestamptz '2026-12-10 12:00:00\+09'\n where c\.status = 'open' and c\.source_kind = 'telegram' and c\.ask_from is not null/);
  assert.match(sql,/having bool_and\(/,'모든 줄이 나일 때만(섞인 묶음 제외)');
  assert.doesNotMatch(sql.replace(/--.*$/gm,'').replace(/array\['[^']*'\]/,''),/\bdelete\b|\bgrant\b|\brevoke\b|create policy|alter table|drop /i);
  assert.match(sql,/values \('20261210120000', 'forget_own_tg_drop'/);
});

test('FGS2 rollback: 표시 시각으로 옮긴 줄만 되돌리고 기록 1행을 지운다',()=>{
  assert.equal(back.split(MARK).length-1,2);
  assert.match(back,/set status = 'suggested', drop_reason = null, decided_at = null/);
  assert.match(back,/set status = 'open', decided_at = null/);
  assert.match(back,/delete from supabase_migrations\.schema_migrations where version = '20261210120000' and name = 'forget_own_tg_drop';/);
});

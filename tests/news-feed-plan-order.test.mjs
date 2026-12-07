// V88-N1: DB 예약(app_feed_settle)은 계획 응답의 앞 40개 매체만 일로 만든다. 카탈로그가 40곳을 넘으면 뒤쪽(취미·축구·AI·역사 같은 주제 묶음)이 한 번도 안 읽힌다.
// 고침: run_plan이 '읽은 지 가장 오래된 매체부터' 순서로 돌려줘 돌아가며 읽히게 한다. 소급(backfill) 입구의 날짜 거르기도 함께 지킨다.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const H=await import('../supabase/functions/news-feed/handler.ts');
const C=await import('../supabase/functions/_shared/news-catalog.ts');
const src=readFileSync(new URL('../supabase/functions/news-feed/handler.ts',import.meta.url),'utf8');
const sql=readFileSync(new URL('../supabase/migrations/20261106040000_feed_cron_tables.sql',import.meta.url),'utf8');
const on=C.NEWS_CATALOG.filter(s=>s.on===true).map(s=>s.key);

test('the database plan cap is 40 and the enabled catalog is bigger (the cause)',()=>{
 assert.match(sql,/limit 40\) k;/);
 assert.equal(H.PLAN_CAP,40);
 assert.ok(on.length>H.PLAN_CAP,`기본 켬 매체 ${on.length}곳 > 40`);
});

test('without ordering, topic categories after the first 40 are never planned (reproduces the bug)',()=>{
 const planned=new Set(on.slice(0,H.PLAN_CAP));
 const topics=C.NEWS_CATALOG.filter(s=>['life','culture','history','football','tech'].includes(s.region)&&s.on);
 assert.ok(topics.some(s=>!planned.has(s.key)),'카탈로그 차례 그대로면 일부 주제 매체는 계획에서 빠진다');
});

test('orderMediaPlan: never-read first, then stalest, ties by catalog order',()=>{
 const [a,b,c,d]=on;
 const last=new Map([[a,300],[b,100],[d,200]]);
 assert.deepEqual(H.orderMediaPlan([a,b,c,d],last),[c,b,d,a]);
 assert.deepEqual(H.orderMediaPlan([d,c],new Map()),[c,d]);
});

test('rotating 40 per run covers every enabled source within three runs',()=>{
 const last=new Map();let t=1;
 const seen=new Set();
 for(let run=0;run<3;run++){
  for(const k of H.orderMediaPlan(on,last).slice(0,H.PLAN_CAP)){seen.add(k);last.set(k,t++);}
 }
 assert.equal(seen.size,on.length);
 for(const s of C.NEWS_CATALOG.filter(s=>['life','culture','history','football','tech'].includes(s.region)&&s.on))assert.ok(seen.has(s.key),s.key);
});

test('run_plan uses the ordering and backfill is a cron-only action with fixed body',()=>{
 assert.match(src,/orderMediaPlan\(\[\.\.\.\(await enabledMedia\(db\)\)\.keys\(\)\], await lastOkByKey\(db\)\)/);
 assert.match(src,/cronActions = \[[^\]]*"backfill"\]/);
 assert.doesNotMatch(src.match(/userActions = \[[^\]]*\]/)[0],/backfill/);
 assert.match(src,/exactKeys\(b, \["source", "days"\]\)/);
 assert.match(src,/BACKFILL_MAX_DAYS/);
});

test('tooOldForDays: only a known publish time older than N days is skipped',()=>{
 const now=Date.parse('2026-12-07T00:00:00Z');
 assert.equal(H.tooOldForDays('2026-11-06T23:00:00Z',now,30),true);
 assert.equal(H.tooOldForDays('2026-11-07T01:00:00Z',now,30),false);
 assert.equal(H.tooOldForDays(null,now,30),false,'날짜 모름은 받음');
 assert.equal(H.tooOldForDays('x',now,30),false);
 assert.equal(H.BACKFILL_MAX_DAYS,35);
});

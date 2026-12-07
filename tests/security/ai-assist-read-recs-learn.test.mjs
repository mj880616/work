import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

// READ-추천 ④ AI 갱신(설계 docs/design/reading-recommend.md 4-2 나·6·11-3절): 관심 주제 후보 만들기(now_interests)에 더한 재료 셈.
// 순수 함수만(합성 자료). 처리기 전체 흐름(모의 AI 응답·실패·한도)은 tests/security/ai-assist-now-detail.test.mjs 'READ-추천 ④' 시험.
const L=await import('../../supabase/functions/ai-assist/read-recs-learn.ts');
const {DEFAULT_READ_TOPIC_NAMES}=await import('../../app/home-read-topics.mjs');

const WS='a0000000-0000-4000-8000-000000000001',OTHER='a0000000-0000-4000-8000-000000000002';
const id=n=>`c0000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const note=(n,body,extra={})=>({id:id(n),workspace_id:WS,place:'read',kind:'note',parent_id:null,body,active:true,created_at:'2026-12-01T00:00:00Z',updated_at:'2026-12-01T00:00:00Z',...extra});

test('새 평가·의견 수: 마지막 AI 후보 뒤 것만(처음이면 전부), 의견은 고친 시각도 센다',()=>{
  const ratings=[{rated_at:'2026-12-01T01:00:00Z'},{rated_at:'2026-11-30T01:00:00Z'},{rated_at:'x'}];
  const wishes=[note(1,'a',{created_at:'2026-11-29T00:00:00Z',updated_at:'2026-12-01T02:00:00Z'}),note(2,'b',{created_at:'2026-11-29T00:00:00Z',updated_at:'2026-11-29T00:00:00Z'})];
  assert.equal(L.freshLearnCount(ratings,wishes,'2026-12-01T00:00:00Z'),2);
  assert.equal(L.freshLearnCount(ratings,wishes,null),4);
  assert.equal(L.freshLearnCount(null,undefined,null),0);
});

test('의견 재료: 내 읽기 곳 켠 글만, 검사에 걸린 글은 통째로 빼고, 답글은 부모 아래 오래된 순 3개까지, 의견 20개까지',()=>{
  const rows=[
    note(1,'첫 의견'),
    note(5,'답 4',{parent_id:id(1)}),note(4,'답 3',{parent_id:id(1)}),
    note(3,'답 2',{parent_id:id(1)}),note(2,'답 1',{parent_id:id(1)}),
    note(6,'비밀 sk-abcdefghijklmnopqrstuvwxyz0123456789'),
    note(7,'꺼 둔 의견',{active:false}),note(8,'꺼진 부모의 답',{parent_id:id(7)}),
    note(9,'남의 의견',{workspace_id:OTHER}),note(10,'브리핑 의견',{place:'brief'}),note(11,'평가 줄',{kind:'rate'}),
    note(12,'어머니 이야기'),note(13,'<script>x</script>'),
  ];
  // 목록은 최근 것부터 온다(created_at desc) — 답글은 뒤집어 오래된 것부터 붙인다.
  const out=L.wishMaterial(rows,WS);
  assert.deepEqual(out.map(w=>w.text),['첫 의견']);
  assert.deepEqual(out[0].replies,['답 1','답 2','답 3']);
  const many=Array.from({length:30},(_,i)=>note(100+i,`의견 ${i}`));
  assert.equal(L.wishMaterial(many,WS).length,L.LEARN_WISHES_SEND);
  assert.equal(L.wishMaterial([note(1,'가'.repeat(301))],WS).length,0,'300자 넘으면 뺌');
  assert.deepEqual(L.wishMaterial([note(1,'두 줄\n의견')],WS),[{text:'두 줄 의견',replies:[]}]);
});

test('평가 재료: 제목·매체만, 좋아요·별로예요 각 10개, 남의 줄·못 찾은 글·검사에 걸린 제목은 뺌',()=>{
  const ratings=[
    ...Array.from({length:12},(_,i)=>({workspace_id:WS,news_article_id:id(i+1),outside_article_id:null,rating:1})),
    {workspace_id:WS,news_article_id:null,outside_article_id:id(50),rating:-1},
    {workspace_id:OTHER,news_article_id:id(60),outside_article_id:null,rating:-1},
    {workspace_id:WS,news_article_id:id(70),outside_article_id:null,rating:-1},
    {workspace_id:WS,news_article_id:id(99),outside_article_id:null,rating:-1},
  ];
  const ids=L.ratedIds(ratings,WS);
  assert.ok(!ids.news.includes(id(60)),'남의 평가는 찾아보지 않음');
  const news=[...Array.from({length:12},(_,i)=>({id:id(i+1),title:`가상 글 ${i+1}`,publisher:'가상신문',url:'https://x.example',summary:'요약'})),{id:id(60),title:'남의 글',publisher:'가'},{id:id(70),title:'문의 010-1234-5678',publisher:'가상신문'}];
  const outside=[{id:id(50),title:'Synthetic post',title_ko:'가상 성명',source_key:'nope-unknown'}];
  const {liked,disliked}=L.ratedMaterial(ratings,news,outside,WS);
  assert.equal(liked.length,10);
  assert.deepEqual(liked[0],{title:'가상 글 1',source:'가상신문'});
  assert.deepEqual(disliked,[{title:'가상 성명',source:''}]);
  assert.ok(!JSON.stringify({liked,disliked}).includes('http')&&!JSON.stringify({liked,disliked}).includes('요약'));
});

test('기본 관심 주제 이름은 화면 사본과 같다(겹침 거르기에 씀)',()=>{
  assert.deepEqual(L.defaultTopicNames(),[...DEFAULT_READ_TOPIC_NAMES]);
});

test('소스: 의견·평가는 사용자 로그인으로 읽기만 — 서버 열쇠 표·쓰기 길에 없음, 반영 줄(applied)은 쓰지 않음',()=>{
  const nd=readFileSync('supabase/functions/ai-assist/now-detail.ts','utf8');
  const tables=/const SERVICE_TABLES = Object\.freeze\(\{([\s\S]*?)\}/.exec(nd)[1];
  assert.doesNotMatch(tables,/app_ai_feedback|app_read_ratings/);
  assert.doesNotMatch(nd,/applied/);
  const learn=readFileSync('supabase/functions/ai-assist/read-recs-learn.ts','utf8');
  assert.doesNotMatch(learn,/SERVICE_ROLE|Deno\.env|fetch\(|method:/);
});

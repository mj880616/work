import test from 'node:test';
import assert from 'node:assert/strict';

// READ-추천 ② 서버(S73-147, 설계 docs/design/reading-recommend.md 4-1·8절 ②): 공용 점수 _shared/read-rank.ts.
// - 홈 '읽을 만한 글' 점수는 home-day-picks.ts에서 글자 그대로 옮겼다 → 같은 함수(다시 내보내기)·같은 재료 같은 결과(고정 기대값).
// - 추천: 제외 키워드 빠짐, 매체 1/3 상한, 외국 2~3, 이유 한 줄, 반응 신호 매체 점수, 하루 개수.
// 합성 글만(가상 매체·가상지부), 네트워크 없음.
const rr=await import('../supabase/functions/_shared/read-rank.ts');
const hd=await import('../supabase/functions/ai-assist/home-day-picks.ts');

const id=i=>`c0000000-0000-4000-8000-${String(i).padStart(12,'0')}`;
const at=i=>new Date(Date.parse('2026-12-01T00:00:00Z')+i*60000).toISOString();
const row=(i,title,extra={})=>({id:id(i),title,publisher:'가상신문',summary:'',url:`https://news.example.test/${i}`,at:at(i),group:'news',paid:false,sourceKey:'',type:'news',...extra});

test('홈 점수는 공용 한 곳: home-day-picks.ts가 같은 함수를 다시 내보낸다',()=>{
  for(const k of ['rankReads','readTopics','topicsOf','ratingTaste','tasteScore','readRatingsOf','seenReads','toNewsRow','newsGroupOf','isBrief','titleKeyOf','cleanCtx'])assert.equal(hd[k],rr[k],k);
  for(const k of ['DAY_NEWS_MAX','DAY_FOREIGN_SEND','DAY_RATING_EXAMPLES','DAY_RATINGS_READ_MAX','DAY_RATINGS_LOOKUP_MAX','READ_TOPICS_MAX'])assert.equal(hd[k],rr[k],k);
  assert.equal(hd.DEFAULT_READ_TOPICS,rr.DEFAULT_READ_TOPICS);assert.equal(hd.READS_GROUP_KEYS,rr.READS_GROUP_KEYS);assert.equal(hd.FAMILY_WORDS,rr.FAMILY_WORDS);
});

test('같은 재료 → 홈 먼저 줄이기 결과가 옮기기 전과 같다(고정 기대값)',()=>{
  // 옮기기 전 main(76686c4) home-day-picks.ts로 같은 재료를 돌려 얻은 차례·점수.
  const rows=[
    row(1,'노동 파업 분석',{summary:'가'.repeat(130)}),
    row(2,'[속보] 가상 사고'),
    row(3,'가상지부 교섭 결렬'),
    row(4,'Arsenal tactics review',{group:'foreign',sourceKey:'guardian'}),
    row(5,'사설: 공공기관 정원',{group:'opinion',sourceKey:'ed-x'}),
    row(6,'연예 가십 모음',{sourceKey:'gossip-x'}),
    row(7,'유료 철도 기획',{paid:true}),
    row(8,'노동 파업 분석'),
    row(9,'지난주 본 글'),
  ];
  const topics=rr.readTopics([{topic:'역사',state:'dropped'}]);
  const taste=rr.ratingTaste([{rating:-1,title:'연예 가십 모음',sourceKey:'gossip-x',group:'news'},{rating:1,title:'다른 글',sourceKey:'guardian',group:'foreign'}],topics);
  const seen={ids:new Set([id(9)]),titles:new Set()};
  const got=rr.rankReads(rows,{topics,names:['가상지부 교섭본부','가상지부'],seen,taste,max:5}).map(r=>[r.id.slice(-2),r.score,r.topics.join('|')]);
  assert.deepEqual(got,[
    ['04',8,'아스날|해외축구 전술'],
    ['05',5,'공공기관 정책'],
    ['03',2,''],
    ['01',2,'노동'],
    ['07',-2,'철도·공공교통'],
  ]);
});

test('추천 점수: 제외 키워드 걸린 글은 빠지고(-8), 세 번째 관심 주제까지 +2, 반응 매체 ±1, 이유 한 줄은 큰 기여 둘',()=>{
  const {topics,avoid}=rr.recKeywords([
    {place:'read',side:'like',state:'confirmed',topic:'노동'},
    {place:'read',side:'avoid',state:'confirmed',topic:'연예·가십'},
    {place:'read',side:'avoid',state:'dropped',topic:'날씨'}, // 뺀 제외 칩은 쓰지 않는다
    {place:'read',side:'avoid',state:'candidate',topic:'코딩'}, // 후보는 아직 쓰지 않는다
    {place:'brief',side:'rule',state:'confirmed',topic:'숫자는 표로'}, // 다른 곳 규칙
  ]);
  assert.deepEqual(avoid,['연예·가십','연예','가십']);
  assert.ok(topics.some(t=>t.topic==='노동'));
  const sig={sources:new Map([['good-x',1],['bad-x',-1]]),dismissed:new Set([id(30)])};
  const rows=[
    row(10,'노동 철도 파업과 국회',{sourceKey:'good-x'}), // 관심 셋(노동·철도·한국 정치) + 저장한 매체
    row(11,'연예 가십 노동',{sourceKey:'bad-x'}),
    row(12,'가상 글 하나'),
    row(30,'관심 없음 받은 글'),
  ];
  for(let i=13;i<25;i++)rows.push(row(i,`가상 평범 글 ${i}번`));
  const pool=rr.scoreRecs(rows,{topics,avoid,signals:sig});
  assert.ok(!pool.some(r=>r.id===id(30)),'관심 없음(dismiss) 글은 빠진다');
  const top=pool[0];
  assert.equal(top.id,id(10));
  assert.equal(top.topics.length,3,'추천은 관심 주제 셋까지');
  assert.equal(top.score,3*2+1,'관심 셋 +6, 저장한 매체 +1');
  assert.equal(top.why,'노동 · 철도·공공교통');
  const bad=pool.find(r=>r.id===id(11));
  assert.equal(bad.score,2-8*2-1,'관심 +2, 제외 낱말 둘(연예·가십) -16, 관심 없음 매체 -1');
  const picked=rr.pickRecs(pool,10).map(r=>r.id);
  assert.equal(picked.length,10);
  assert.ok(!picked.includes(id(11)),'제외 키워드 걸린 글은 묶음에서 빠진다(다른 글이 있으면 — 매체 상한 때문에 끼어들지 않음)');
  const all=rr.pickRecs(pool,20);
  assert.equal(all.at(-1).id,id(11),'다른 글로 다 채우지 못할 때만 맨 끝에');
  assert.equal(rr.avoidHits({title:'연예',summary:''},['연']),0,'한 글자 낱말은 보지 않는다');
  assert.equal(pool.find(r=>r.id===id(12)).why,'새 글','기여가 없으면 이유는 새 글');
});

test('묶음: 한 매체는 1/3까지, 외국 글은 2~3개, 모자라면 상한을 풀어 채운다',()=>{
  const rows=[];
  for(let i=1;i<=12;i++)rows.push(row(i,`가상 매체 하나 글 ${i}`,{sourceKey:'one-x',summary:'나'.repeat(130)}));
  for(let i=21;i<=26;i++)rows.push(row(i,`가상 외국 글 ${i}`,{sourceKey:`f${i}-x`,group:'foreign'}));
  for(let i=31;i<=40;i++)rows.push(row(i,`가상 다른 글 ${i}`,{sourceKey:`o${i}-x`}));
  const pool=rr.scoreRecs(rows,{});
  const got=rr.pickRecs(pool,15);
  assert.equal(got.length,15);
  assert.equal(got.filter(r=>r.sourceKey==='one-x').length,5,'15개 묶음에 한 매체 5개까지');
  const f=got.filter(r=>r.group==='foreign').length;
  assert.ok(f>=2&&f<=3,'외국 2~3: '+f);
  assert.equal(new Set(got.map(r=>r.id)).size,15);
  // 글이 모자라면 상한을 풀어 채운다(같은 매체 글만 있을 때).
  const only=rr.scoreRecs(rows.slice(0,12),{});
  assert.equal(rr.pickRecs(only,10).length,10);
  assert.equal(rr.pickRecs(only,25).length,12,'최대 20, 있는 만큼');
  assert.equal(rr.pickRecs(rr.scoreRecs(rows,{}),99).length,20);
  // 외국 글이 높은 점수여도 셋까지(다른 글이 있으면).
  const many=[...Array.from({length:10},(_,i)=>row(50+i,`가상 해외 ${i}`,{sourceKey:`ff${i}-x`,group:'foreign'})),...Array.from({length:10},(_,i)=>row(70+i,`가상 국내 ${i}`,{sourceKey:`dd${i}-x`}))];
  assert.equal(rr.pickRecs(rr.scoreRecs(many,{}),10).filter(r=>r.group==='foreign').length,3);
});

test('같은 제목은 하나만·짧은 글·본 글·👎 같은 제목은 빠진다(홈 규칙 그대로)',()=>{
  const taste=rr.ratingTaste([{rating:-1,title:'가상 싫은 글',sourceKey:'',group:'news'}],[]);
  const pool=rr.scoreRecs([row(1,'가상 같은 글'),row(2,'가상 같은 글!'),row(3,'[속보] 가상'),row(4,'가상 본 글'),row(5,'가상 싫은 글')],{seen:{ids:new Set([id(4)]),titles:new Set()},taste});
  assert.deepEqual(pool.map(r=>r.id),[id(1)]);
});

test('반응 신호: 별표·보관·메모 매체 +1, 관심 없음 매체 -1, 같은 글은 가장 최근 관심 없음/되돌리기만, 남의 줄은 버림',()=>{
  const W='a0000000-0000-4000-8000-000000000001';
  const src=new Map([[id(1),'good-x'],[id(2),'bad-x'],[id(3),'back-x'],[id(4),'other-x']]);
  const s=rr.recSignals([
    {workspace_id:W,article_id:id(1),action:'star'},
    {workspace_id:W,article_id:id(2),action:'dismiss'},
    {workspace_id:W,article_id:id(3),action:'undismiss'}, // 가장 최근이 되돌리기
    {workspace_id:W,article_id:id(3),action:'dismiss'},
    {workspace_id:'a0000000-0000-4000-8000-000000000009',article_id:id(4),action:'star'},
    {workspace_id:W,article_id:'not-a-uuid',action:'star'},
    {workspace_id:W,article_id:id(1),action:'open'},
  ],src,W);
  assert.deepEqual([...s.sources].sort(),[['bad-x',-1],['good-x',1]]);
  assert.deepEqual([...s.dismissed],[id(2)]);
});

test('공용 글 줄 → 재료: 비밀 모양 버림·연락처 지움·https만, 사회운동 글은 읽을 거리(외국어는 외국) 묶음',()=>{
  const n=rr.articleRow({id:id(1),title:'가상 노동 글 010-1234-5678',summary:'요약',publisher:'가상신문',url:'http://x.test/a',created_at:at(1),source_key:'nyt',lang:'en',state:'paywall'},'news');
  assert.equal(n.type,'news');assert.match(n.title,/\[전화\]/);assert.equal(n.url,'');assert.equal(n.group,'foreign');assert.equal(n.paid,true);
  const o=rr.articleRow({id:id(2),title:'가상 연대 글',summary_ko:'요약',url:'https://x.test/b',fetched_at:at(2),source_key:'move-x',lang:'ko'},'outside');
  assert.deepEqual([o.type,o.group,o.paid,o.summary,o.at],['outside','reads',false,'요약',at(2)]);
  assert.equal(rr.articleRow({id:id(3),title:'x',lang:'de',url:'https://x.test'},'outside').group,'foreign');
  assert.equal(rr.articleRow({id:id(4),title:'sk-'+'a'.repeat(40)},'news'),null,'비밀 모양 제목은 버림');
  assert.equal(rr.articleRow({id:'bad',title:'가상'},'news'),null);
});

test('하루 개수와 저장 모양',()=>{
  for(const n of [10,12,15,20])assert.equal(rr.recSizeOf({rec_size:n}),n);
  for(const v of [null,{},{rec_size:11},{rec_size:'15'},{rec_size:25},[15],{rec_size:15.5}])assert.equal(rr.recSizeOf(v),15);
  const c=rr.scoreRecs([row(1,'가상 노동 글')],{topics:rr.readTopics([])})[0];
  assert.deepEqual(Object.keys(rr.recItemOf(c)).sort(),['id','score','type','why'],'제목·주소는 저장하지 않는다');
  const items=rr.recItems([{type:'news',id:id(1).toUpperCase(),score:3,why:'노동'},{type:'x',id:id(2),score:1,why:''},{type:'outside',id:id(3),score:'1',why:''},{type:'outside',id:id(4),score:1,why:'가'.repeat(80)},null]);
  assert.deepEqual(items.map(i=>i.id),[id(1),id(4)]);assert.equal([...items[1].why].length,rr.REC_WHY_CHARS);
  assert.deepEqual([...rr.recSeenIds([{recs:[{type:'news',id:id(5),score:1,why:''}]},{recs:'bad'}])],[id(5)]);
});

// 분류별 최소 자리(2026-12-08 사용자 결정, 설계 4-1): 사설·칼럼 3 · 외국 2~3 · 단체 글 2~3, 나머지는 점수 순.
const mix=(opN,orgN)=>[
  ...Array.from({length:30},(_,i)=>row(100+i,`가상 국내 글 ${i}`,{sourceKey:`n${i}-x`,summary:'가'.repeat(130)})),
  ...Array.from({length:opN},(_,i)=>row(200+i,`가상 사설 ${i}`,{sourceKey:`op${i}-x`,group:'opinion'})),
  ...Array.from({length:6},(_,i)=>row(300+i,`가상 해외 ${i}`,{sourceKey:`fo${i}-x`,group:'foreign'})),
  ...Array.from({length:orgN},(_,i)=>row(400+i,`가상 단체 글 ${i}`,{sourceKey:`og${i}-x`,group:'reads',type:'outside'})),
];
const cnt=(got,cat)=>got.filter(r=>rr.recCategoryOf(r)===cat).length;
test('분류별 최소 자리: 점수가 낮아도 사설 3·외국 2~3·단체 글 2~3이 들어간다',()=>{
  const pool=rr.scoreRecs(mix(8,8),{});
  const got=rr.pickRecs(pool,10);
  assert.equal(got.length,10);
  assert.ok(cnt(got,'opinion')>=3,'사설 '+cnt(got,'opinion'));
  const f=cnt(got,'foreign'),o=cnt(got,'org');
  assert.ok(f>=2&&f<=3,'외국 '+f);
  assert.ok(o>=2&&o<=3,'단체 '+o);
  assert.equal(new Set(got.map(r=>r.id)).size,10);
});
test('분류 후보가 모자라면 있는 만큼, 나머지는 점수 순으로 하루 개수를 채운다',()=>{
  const got=rr.pickRecs(rr.scoreRecs(mix(1,0),{}),12);
  assert.equal(got.length,12);
  assert.equal(cnt(got,'opinion'),1,'있는 만큼');
  assert.equal(cnt(got,'org'),0);
  assert.ok(cnt(got,'foreign')>=2);
  assert.equal(got.length,12,'rec_size 그대로');
});
test('하루 개수가 작아도 개수를 넘지 않는다(최소 자리 합 7 > size 5)',()=>{
  const pool=rr.scoreRecs(mix(8,8),{});
  const got=rr.pickRecs(pool,5);
  assert.equal(got.length,5);
  assert.equal(cnt(got,'opinion'),3,'앞 분류부터 채운다');
  assert.equal(cnt(got,'foreign'),2);
  for(const n of [10,12,15,20])assert.equal(rr.pickRecs(pool,n).length,n);
});
test('단체 글은 3개까지(점수가 높아도 다른 글이 있으면)',()=>{
  const rows=[...Array.from({length:10},(_,i)=>row(500+i,`가상 단체 ${i}`,{sourceKey:`og${i}-x`,group:'reads',type:'outside',summary:'가'.repeat(130)})),...Array.from({length:12},(_,i)=>row(600+i,`가상 국내 ${i}`,{sourceKey:`dn${i}-x`}))];
  assert.equal(cnt(rr.pickRecs(rr.scoreRecs(rows,{}),10),'org'),3);
});

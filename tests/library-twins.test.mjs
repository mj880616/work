// 빠짐10(LIB-정리보충 ⑤): 같은 글 원본 두 개(웹 + PDF/HWP)를 한 줄로 묶는 규칙 시험. 이름은 모두 합성 값.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {findTwins,twinPlan,withTwins,pickCountText,twinKey,isWebOriginal} from '../app/library-twins.mjs';

const doc=(id,title,file_name,extra={})=>({id,title,file_name,document_date:'2026-10-20',...extra});

test('웹 + PDF 같은 제목·같은 날짜는 묶고 대표는 웹이 아닌 원본',()=>{
  const files=[doc('w','가상 성명','a.html'),doc('p','가상 성명','a.pdf'),doc('x','다른 글','b.pdf')];
  const t=findTwins(files);
  assert.deepEqual([...t.keys()],['p']);
  assert.deepEqual(t.get('p').map(d=>d.id),['p','w']);
});
test('웹만 둘·PDF만 둘·날짜가 다르면 묶지 않는다',()=>{
  assert.equal(findTwins([doc('a','가상','a.html'),doc('b','가상','b.htm')]).size,0);
  assert.equal(findTwins([doc('a','가상','a.pdf'),doc('b','가상','b.hwp')]).size,0);
  assert.equal(findTwins([doc('a','가상','a.html'),doc('b','가상','b.pdf',{document_date:'2026-10-21'})]).size,0);
});
test('제목이 없으면 확장자 뺀 파일 이름, 띄어쓰기·대소문자 차이는 무시, 사진 묶음 줄은 제외',()=>{
  const t=findTwins([doc('w','','가상  Note.html'),doc('h','','가상 note.hwp'),{id:'s',photoset:true,title:'가상 note'}]);
  assert.deepEqual(t.get('h').map(d=>d.id),['h','w']);
  assert.equal(twinKey({title:'',file_name:''}),'');
  assert.equal(isWebOriginal({file_name:'x.pdf',mime_type:'text/html'}),true);
});
test('twinPlan은 토글마다 따로(다른 폴더의 같은 제목은 묶지 않음)',()=>{
  const nodes=[{files:[doc('w','가상','a.html')],children:[{files:[doc('p','가상','a.pdf')],children:[]}]}];
  assert.equal(twinPlan(nodes).size,0);
  const plan=twinPlan([{files:[doc('w','가상','a.html'),doc('p','가상','a.pdf')],children:[]}]);
  assert.deepEqual(plan.get('w'),{primary:'p',members:['p','w'],isPrimary:false});
  assert.equal(plan.get('p').isPrimary,true);
});
test('접힌 대표 줄을 선택하면 같은 글도 함께, 펼친 묶음은 줄마다',()=>{
  const plan=twinPlan([{files:[doc('w','가상','a.html'),doc('p','가상','a.pdf'),doc('z','다른','z.pdf')],children:[]}]);
  assert.deepEqual(withTwins(['p','z'],plan),['p','w','z']);
  assert.deepEqual(withTwins(['p'],plan,id=>id==='p'),['p']);
  assert.deepEqual(withTwins(['w'],plan),['w']);
});
test('선택한 개수 글자: 접힌 것이 있을 때만 "접힌 n개 포함"',()=>{
  assert.equal(pickCountText(3,0),'3개 선택됨');
  assert.equal(pickCountText(37,27),'37개 선택됨 — 접힌 27개 포함');
});
test('자료실 화면이 이 규칙을 쓰고 자료 행은 삭제하지 않는다(화면에서만 묶음)',()=>{
  const src=readFileSync(new URL('../app/library-upload.js',import.meta.url),'utf8');
  // S55-11 LIB-두칸보기: 두 칸이면 두 칸에 보이는 조각으로 같은 규칙(S56-40: 칸 안에서 펼친 폴더의 자료까지, 펼침 판정을 함께 넘김).
  // S69-68 UI-두칸따로: 칸 펼침은 칸마다(library-two-pane.js own[i]) — 넘기는 판정은 거르는 중 펼침만(그 밖은 칸이 정함).
  assert.match(src,/luTwins=twinPlan\(luTwoActive\(\)\?luTwo\.shownNodes\(tree,k=>filtering&&luIsOpen\(k,filtering,matched\)\):shown\)/);
  // S69-69: 위 막대 개수는 폴더째 고른 것까지 세는 pickCountLabel(폴더가 없으면 그대로 pickCountText 말투)로 쓴다.
  assert.match(src,/pickCountLabel\(/);
  assert.match(readFileSync(new URL('../app/library-pick-folders.mjs',import.meta.url),'utf8'),/return pickCountText\(docCount, hidden\)/);
  assert.doesNotMatch(readFileSync(new URL('../app/library-twins.mjs',import.meta.url),'utf8'),/api\(|fetch\(|DELETE/);
});

// LIB-같은시각그림묶기: 같은 시각(앞 그림과 10초 안)에 올라온 그림 여러 장은 한 묶음(kind:'paste'). 이름은 모두 합성 값.
import {findPasteSets,PASTE_GAP_MS,isImageDoc} from '../app/library-twins.mjs';
const pic=(id,at,extra={})=>({id,title:'붙여넣은 그림',file_name:id+'.png',mime_type:'image/png',created_at:at,...extra});
test('같은 시각 그림: 10초 안에 이어진 그림은 묶고(대표 = 토글 차례 첫 그림), 한 장뿐·그림 아님·사진 묶음 줄은 빼기',()=>{
  assert.equal(PASTE_GAP_MS,10000);
  const files=[pic('b','2026-12-09T01:00:04Z'),pic('a','2026-12-09T01:00:00Z'),{id:'p',file_name:'x.pdf',created_at:'2026-12-09T01:00:02Z'},
    pic('c','2026-12-09T01:00:13Z'),pic('lone','2026-12-09T05:00:00Z'),{id:'s',photoset:true,file_name:'s.png',mime_type:'image/png',created_at:'2026-12-09T01:00:01Z'}];
  const t=findPasteSets(files);
  assert.deepEqual([...t.keys()],['b']);
  assert.deepEqual(t.get('b').map(d=>d.id),['b','a','c'],'chain within 10 s, list order');
  assert.equal(findPasteSets([pic('x','2026-12-09T01:00:00Z'),pic('y','2026-12-09T01:00:11Z')]).size,0,'11 s apart → not one set');
  assert.equal(findPasteSets([pic('x','2026-12-09T01:00:00Z'),pic('y','')]).size,0,'no time → not grouped');
  assert.equal(isImageDoc({file_name:'a.JPG'}),true);assert.equal(isImageDoc({file_name:'a.pdf'}),false);
});
test('같은 시각 그림: twinPlan에 kind paste로 들어가고, 같은 글 묶음 자료는 다시 묶지 않음',()=>{
  const plan=twinPlan([{files:[pic('a','2026-12-09T01:00:00Z'),pic('b','2026-12-09T01:00:02Z')],children:[{files:[pic('c','2026-12-09T01:00:03Z')],children:[]}]}]);
  assert.deepEqual(plan.get('b'),{primary:'a',members:['a','b'],isPrimary:false,kind:'paste'});
  assert.equal(plan.has('c'),false,'another toggle is not joined');
  const tw=twinPlan([{files:[pic('w','2026-12-09T01:00:00Z',{title:'가상',file_name:'w.html',mime_type:'text/html'}),pic('p','2026-12-09T01:00:01Z',{title:'가상',file_name:'p.png'})],children:[]}]);
  assert.equal(tw.get('p').kind,undefined,'same-text twin wins; not re-grouped');
});

// MF1: [사진 n] 안 작은 그림(Drive 파일이 있는 사진 자료)은 같은 시각이어도 묶지 않는다(작은 그림 하나 고르기·옮기기가 다른 사진을 끌고 가지 않게).
test('같은 시각 그림: Drive 파일이 있는 사진 자료(작은 그림)는 묶지 않는다',()=>{
  const at='2026-12-09T01:00:00Z';
  assert.equal(findPasteSets([pic('t1',at,{file_id:'drive-t1'}),pic('t2',at,{file_id:'drive-t2'}),pic('t3',at,{file_id:'drive-t3'})]).size,0);
  const plan=twinPlan([{files:[pic('t1',at,{file_id:'drive-t1'}),pic('t2',at,{file_id:'drive-t2'}),pic('r1',at),pic('r2',at)],children:[]}]);
  assert.equal(plan.has('t1'),false);assert.equal(plan.has('t2'),false);
  assert.deepEqual(plan.get('r2')?.members,['r1','r2'],'rows without a Drive file still group');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import vm from 'node:vm';

// TGBACK ①(요청 #4524): 사용자 PC 백필 스크립트(scripts/tg-backfill/tg_backfill.py)의 순수 함수와
// 그 스크립트가 만든 메시지 JSON이 앱 스크립트(docs/ops/collector-feed.gs) → 서버(parseTelegramBody)에서 소식·후보 재료로 빠지는지 본다.
// 텔레그램·Drive·네트워크 없음. 방·사람·글·번호는 모두 지어낸 것이다.
const SCRIPT_DIR=new URL('../../scripts/tg-backfill/',import.meta.url).pathname;
const SCRIPT=readFileSync(join(SCRIPT_DIR,'tg_backfill.py'),'utf8');
const hasPython=spawnSync('python3',['--version']).status===0;

function py(code){
  const r=spawnSync('python3',['-I','-c',`import sys,json\nsys.path.insert(0,${JSON.stringify(SCRIPT_DIR)})\nimport tg_backfill as t\n${code}`],{encoding:'utf8'});
  assert.equal(r.status,0,r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

test('스크립트 파일: 열쇠·방 번호·폴더 경로를 담지 않고, 텔레그램 값은 환경 변수로만 받는다',()=>{
  assert.match(SCRIPT,/os\.environ\.get\("TG_API_ID"/);assert.match(SCRIPT,/os\.environ\.get\("TG_API_HASH"/);
  assert.ok(!/api_hash\s*=\s*["'][0-9a-f]{20,}/.test(SCRIPT),'api_hash 값이 없다');
  assert.ok(!/-100\d{6,}/.test(SCRIPT),'방 번호 모양이 없다');
  assert.ok(!/delete_messages|send_message|send_file|forward_messages|edit_message|\.remove\(|os\.unlink/.test(SCRIPT),'텔레그램·디스크에서 지우거나 보내지 않는다');
  assert.match(SCRIPT,/"backfill": True/,'모든 메시지에 backfill 표시');
  assert.match(SCRIPT,/flood_sleep_threshold = 0/,'FLOOD_WAIT을 직접 받아 센다');
  const ignore=readFileSync(new URL('../../.gitignore',import.meta.url),'utf8');
  assert.match(ignore,/scripts\/tg-backfill\/\*\.local\.json/);assert.match(ignore,/scripts\/tg-backfill\/\*\.session/);
  // 문서 확장자 목록은 앱 스크립트 수집함 보관과 같다.
  const gs=readFileSync(new URL('../../docs/ops/collector-feed.gs',import.meta.url),'utf8');
  const gsDoc=JSON.parse(/var TG_ARCHIVE_DOC_EXT = (\[[^\]]*\]);/.exec(gs)[1].replace(/'/g,'"'));
  const pyDoc=[.../DOC_EXT = \(([\s\S]*?)\)/.exec(SCRIPT)[1].matchAll(/"([a-z]+)"/g)].map((m)=>m[1]);
  assert.deepEqual(pyDoc,gsDoc);
});

test('순수 함수: 구간 경계(한국 날짜), 달 폴더, 문서만 받기, 파일 이름 정리, 이어 하기 자리',{skip:!hasPython&&'python3 없음'},()=>{
  const out=py(`
from datetime import datetime,timezone
a,b=t.range_bounds("2019-01-01","2019-12-31")
r={}
r["bounds"]=[a.isoformat(),b.isoformat()]
r["month_kst"]=t.month_of(datetime(2019,1,31,16,0,tzinfo=timezone.utc),"kst")
r["month_utc"]=t.month_of(datetime(2019,1,31,16,0,tzinfo=timezone.utc),"utc")
r["plan"]=[t.plan_attachment(m) for m in [
  {"media_type":None},{"media_type":"photo"},{"media_type":"video_note"},{"media_type":"voice"},
  {"media_type":"document","file_name":"가상_공문.HWP","file_size":1000},
  {"media_type":"document","file_name":"가상.zip"},
  {"media_type":"document","file_name":"가상.pdf","file_size":300*1024*1024}]]
r["safe"]=[t.safe_name('가상/공문:초안?.hwp'),t.safe_name('가'*200+'.pptx')[-5:],len(t.safe_name('가'*200+'.pptx'))]
r["offset"]=[t.next_offset(None),t.next_offset({"oldest_id":5123}),t.next_offset({"oldest_id":"x"})]
r["key"]=t.room_state_key(2,"2019-01-01","2019-12-31")
bad=[]
for args in [("2019-12-31","2019-01-01"),("2019-1-1","2019-02-01")]:
  try: t.range_bounds(*args)
  except ValueError: bad.append(True)
r["bad"]=bad
print(json.dumps(r,ensure_ascii=False))`);
  assert.deepEqual(out.bounds,['2018-12-31T15:00:00+00:00','2019-12-31T15:00:00+00:00']);
  assert.equal(out.month_kst,'2019-02');assert.equal(out.month_utc,'2019-01');
  assert.deepEqual(out.plan,['no_media','photo','video','audio',null,'not_doc','too_big']);
  assert.equal(out.safe[0],'가상_공문_초안_.hwp');assert.equal(out.safe[1],'.pptx');assert.equal(out.safe[2],120);
  assert.deepEqual(out.offset,[0,5123,0]);assert.equal(out.key,'2:2019-01-01:2019-12-31');
  assert.deepEqual(out.bad,[true,true]);
});

test('설정 검사: 방 1~20개·방 번호 숫자·구간·폴더 이름 하나만',{skip:!hasPython&&'python3 없음'},()=>{
  const out=py(`
cases=[
 {"out_root":"x","rooms":[{"id":1,"from":"2019-01-01","to":"2019-12-31"}]},
 {"out_root":"x","rooms":[]},
 {"out_root":"x","rooms":[{"id":"1","from":"2019-01-01","to":"2019-12-31"}]},
 {"out_root":"x","rooms":[{"id":1,"from":"2019-01-01","to":"2019-12-31","folder":"../밖"}]},
 {"rooms":[{"id":1,"from":"2019-01-01","to":"2019-12-31"}]},
 {"out_root":"x","month_tz":"pst","rooms":[{"id":1,"from":"2019-01-01","to":"2019-12-31"}]},
]
res=[]
for c in cases:
  try: t.load_config(json.dumps(c)); res.append("ok")
  except ValueError: res.append("bad")
print(json.dumps(res))`);
  assert.deepEqual(out,['ok','bad','bad','bad','bad','bad']);
});

test('만든 메시지 JSON: 수집기 칸 + 보낸 사람·전달 여부·backfill, 앱 스크립트가 읽고 서버가 소식 재료에서 뺀다',{skip:!hasPython&&'python3 없음'},async()=>{
  const recs=py(`
from datetime import datetime,timezone
chat={"peer_id":-1001,"entity_id":1001,"kind":"channel","name":"가상 업무방"}
ms=[
 {"id":501,"date":datetime(2019,3,4,1,0,tzinfo=timezone.utc),"sender_id":9001,"sender_name":"가상 A","text":"가상 안건 공유","forwarded":False},
 {"id":502,"date":datetime(2019,3,4,1,5,tzinfo=timezone.utc),"sender_id":9002,"text":"","forwarded":True,"forward_from_id":7001,"forward_from_name":"가상 전달원","media_type":"document","file_name":"가상_공문.hwp","file_size":2048},
 {"id":503,"date":datetime(2019,3,4,1,6,tzinfo=timezone.utc),"sender_id":9001,"text":"사진","media_type":"photo","skip_reason":"photo","out":True},
]
out=[t.build_record(ms[0],chat,None),t.build_record(ms[1],chat,"files/2019-03/502_가상_공문.hwp"),t.build_record(ms[2],chat,None)]
print(json.dumps(out,ensure_ascii=False))`);
  assert.equal(recs.length,3);
  for(const r of recs){assert.equal(r.backfill,true);assert.equal(r.backfill_kind,'history');assert.equal(r.attachment_pending,false);assert.equal(r.backfill_month,'2019-03');}
  assert.equal(recs[0].date_kst,'2019-03-04T10:00:00+09:00');assert.equal(recs[0].sender_id,9001);assert.equal(recs[0].forwarded,false);
  assert.equal(recs[1].forwarded,true);assert.equal(recs[1].forward_from_id,7001);assert.equal(recs[1].file_extension,'hwp');assert.equal(recs[1].sender_id,9002);
  assert.equal(recs[2].attachment_skipped,'photo');assert.equal(recs[2].sender_is_self,true);
  // 앱 스크립트로 읽기 → 소식 몸통 → 서버 검사
  const sandbox={module:{exports:{}}};vm.createContext(sandbox);
  vm.runInContext(readFileSync(new URL('../../docs/ops/collector-feed.gs',import.meta.url),'utf8'),sandbox,{filename:'collector-feed.gs'});
  const G=sandbox.module.exports;
  const parsed=recs.map((r)=>G.tgFeedParseMessage(JSON.parse(JSON.stringify(r))));
  assert.ok(parsed.every((p)=>p&&p.backfill===true));
  const file=sandbox.tgArchiveFileOf(recs[1],'502');assert.equal(file.kind,'doc');assert.equal(file.name,'가상_공문.hwp');
  const g=G.tgFeedGroupDay(parsed,'2019-03-04');
  const body=JSON.parse(JSON.stringify(G.tgFeedBuildBody({day:'2019-03-04',roomKey:'-1001',roomLabel:'가상 업무방',total:3,part:1,attempt:1,messages:G.tgFeedAssignSenders(g.messages)})));
  assert.ok(body.messages.length>=1&&body.messages.every((m)=>m.backfill===true));
  const {parseTelegramBody}=await import('../../supabase/functions/collector-feed/handler.ts');
  // 서버는 92일보다 오래된 날을 원래부터 받지 않는다(첫 번째 벽). 92일 안의 날로 옮겨도 backfill 메시지는 빠진다(두 번째 벽).
  assert.throws(()=>parseTelegramBody(body,'2026-12-15'),/INVALID_BODY/);
  const recent={...body,day:'2026-12-10',messages:body.messages.map((m,i)=>({...m,at:`2026-12-10T01:0${i}:00.000Z`}))};
  const input=parseTelegramBody(recent,'2026-12-15');
  assert.equal(input.messages.length,0);assert.equal(input.backfillDropped,body.messages.length);
  // 수집함 보관(검색용 사본, AI 없음)에는 그대로 들어간다 — 과거 기록이 가는 곳.
  const rows=sandbox.tgArchiveRows(parsed,{},null,'');
  assert.deepEqual(JSON.parse(JSON.stringify(rows.map((r)=>r.id))),['501','502','503']);
});

test('디스크 쓰기: 이미 있는 메시지 파일은 건드리지 않는다(방 + 메시지 번호 중복 방지), 상태 파일은 이어 하기 자리를 남긴다',{skip:!hasPython&&'python3 없음'},()=>{
  const dir=mkdtempSync(join(tmpdir(),'tgbf-'));
  try{
    const msgDir=join(dir,'room','messages','2019-03');mkdirSync(msgDir,{recursive:true});
    writeFileSync(join(msgDir,'501.json'),'{"원래":"수집기"}');
    const out=py(`
import os
d=${JSON.stringify(dir)}
a=t.write_json_new(os.path.join(d,"room","messages","2019-03","501.json"),{"backfill":True})
b=t.write_json_new(os.path.join(d,"room","messages","2019-03","502.json"),{"backfill":True})
st={"rooms":{"1:2019-01-01:2019-12-31":{"oldest_id":480,"done":False}}}
t.save_state(os.path.join(d,"state.local.json"),st)
back=t.load_state(os.path.join(d,"state.local.json"))
print(json.dumps([a,b>0,t.next_offset(back["rooms"]["1:2019-01-01:2019-12-31"]),t.load_state(os.path.join(d,"없음.json"))]))`);
    assert.deepEqual(out,[0,true,480,{}]);
    assert.equal(readFileSync(join(msgDir,'501.json'),'utf8'),'{"원래":"수집기"}','수집기 파일 그대로');
    assert.deepEqual(readdirSync(msgDir).sort(),['501.json','502.json']);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

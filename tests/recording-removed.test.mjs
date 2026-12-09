// V93-RM1(요청 #3872, 2026-12-09 사용자 결정 '녹음 기능 전체 삭제 — 녹음은 앱 밖에서만 한다'):
// 앱 안에서 녹음하는 기능(노트북 녹음·폰 앱 녹음·녹음 띠·[녹음] 단추·마이크 권한)이 화면·경로·불러오기·폰 앱 어디에도 없다.
// 이미 저장된 녹음 파일·회의 결과·회의록 전문(데이터)은 지우지 않으므로 그 자료를 보여 주는 길은 남는다(이 시험은 '녹음하는 길'만 본다).
import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';

const root = new URL('../', import.meta.url);
const read = p => readFileSync(new URL(p, root), 'utf8');
const has = p => existsSync(new URL(p, root));

test('녹음기 파일은 없다(화면·폰 앱)', () => {
  for (const f of [
    'app/meeting-recorder.js', 'app/meeting-recorder.css', 'app/meeting-recorder-model.mjs',
    'app/phone-recorder.js', 'app/phone-recorder.css', 'app/phone-recorder-core.mjs',
    'android-app/app/src/main/java/kr/or/kptu/work/RecorderService.kt',
    'android-app/app/src/main/java/kr/or/kptu/work/RecordHub.kt',
    'android-app/app/src/main/java/kr/or/kptu/work/RecordStore.kt',
    'android-app/app/src/main/java/kr/or/kptu/work/RecordRules.kt',
  ]) assert.equal(has(f), false, f);
});

test('앱 껍데기는 녹음기를 불러오지 않는다', () => {
  const loader = read('app/loader-v2.js');
  assert.doesNotMatch(loader, /meeting-recorder|phone-recorder/);
  assert.match(loader, /import\('\.\/meeting-join\.js'\)/, '보고 합치기(녹음과 무관)는 그대로');
  assert.doesNotMatch(read('app/index.html'), /recPendingLine|rec-pending/, "'끝나지 않은 녹음' 줄 자리 없음");
});

test('사업 관리 [+] 메뉴는 [새 사업 보고] / [사업영역 관리]뿐이고 [녹음] 줄이 없다', () => {
  const team = read('app/team.js');
  assert.doesNotMatch(team, /data-report-rec|recorderItem|KPTUMeetingRecorder|KPTUPhoneRecorder/);
  assert.match(team, /data-report-new>새 사업 보고<\/button>'\)\+word\('<hr class="biz-add-sep" role="separator"><button type="button" class="row-act biz-add-quiet" data-report-areas>사업영역 관리/);
  assert.doesNotMatch(read('app/meeting-ui.css'), /data-report-rec/);
});

test('사업 보고 창 머리 줄에 [녹음]이 없다(고치는 중 머리 줄은 [취소][저장])', () => {
  const mrd = read('app/meeting-round-detail.js');
  assert.doesNotMatch(mrd, /mrdRecordBtn|mrd-record-btn|mrdPaintRecord|KPTUMeetingRecorder/);
  assert.match(mrd, /<div class="mrd-head-ends head-btns"><button id="mrdMore"/);
});

// app/ 아래(밖에서 가져온 라이브러리 폴더 제외)에서 마이크를 쥐는 코드가 없다.
function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (/^(markdown-lib|editor-lib|pdf-lib|hwp-lab)$/.test(name) || /-\d+\.\d+\.\d+$/.test(name)) continue;
      walk(p, out);
    } else if (/\.(m?js|html)$/.test(name)) out.push(p);
  }
  return out;
}
test('app/에 마이크를 쥐거나 녹음하는 코드가 없다(MediaRecorder·getUserMedia)', () => {
  const files = walk(new URL('app', root).pathname);
  assert.ok(files.length > 100);
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /\bMediaRecorder\b|getUserMedia/, f);
});

test('폰 앱은 마이크 권한·녹음 서비스·녹음 위젯 칸이 없다', () => {
  for (const m of ['android-app/app/src/main/AndroidManifest.xml', 'android-app/app/src/play/AndroidManifest.xml']) {
    const x = read(m);
    assert.doesNotMatch(x, /RECORD_AUDIO|FOREGROUND_SERVICE_MICROPHONE|RecorderService|RecordActionActivity|foregroundServiceType="microphone"/, m);
  }
  const main = read('android-app/app/src/main/java/kr/or/kptu/work/MainActivity.kt');
  assert.doesNotMatch(main, /RecordHub|"rec:|RECORD_AUDIO/);
  assert.equal(has('android-app/app/src/main/res/drawable/widget_tile_record.xml'), false);
  assert.doesNotMatch(read('android-app/app/src/main/java/kr/or/kptu/work/WidgetActions.kt'), /\bRECORD\b/);
});

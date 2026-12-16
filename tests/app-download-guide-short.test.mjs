// 요청 4140(2026-12-11 사용자 결정): 앱 내려받기 안내 줄이기 · 설치한 앱 안에서는 설치 줄 빼기.
// - 안내 창: 기기별 탭·단계 설명 없음. 안드로이드·윈도우는 단추 하나, 아이폰·맥은 '공유 → …에 추가' 한 줄.
// - 계정 메뉴(폰 [메뉴] 창·PC 계정 메뉴): 브라우저일 때만 '앱 내려받기' 한 줄, 폰 앱·설치한 창 안에서는 없음. [PC에 앱 설치] 줄은 안내 창 안으로 합침.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {APP_GUIDE, deviceOf, showDownloadEntry} from '../app/guide-content.mjs';

const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-F956N) Chrome/125 Mobile Safari/537.36';
const APP = `${ANDROID} KPTUAndroid/0.5.10`;
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) Safari/605';

test('안내 글: 기기마다 단추 하나 또는 한 줄, 단계·탭 없음', () => {
  assert.deepEqual(APP_GUIDE.android, {action: 'android'});
  assert.deepEqual(APP_GUIDE.windows, {action: 'install'});
  assert.deepEqual(APP_GUIDE.iphone, {line: '공유 → 홈 화면에 추가'});
  assert.deepEqual(APP_GUIDE.mac, {line: '공유 → Dock에 추가'});
  for (const g of Object.values(APP_GUIDE)) { assert.equal('steps' in g, false); assert.equal('note' in g, false); }
  assert.equal(deviceOf(ANDROID), 'android'); assert.equal(deviceOf(IPHONE), 'iphone'); assert.equal(deviceOf(MAC), 'mac'); assert.equal(deviceOf(PC), 'windows');
  const src = read('app/app-download-guide.js');
  assert.doesNotMatch(src, /role', 'tab|adg-tabs|adg-steps|adg-step\b/);
});

test("계정 메뉴 '앱 내려받기' 줄: 브라우저일 때만, 폰 앱·설치한 창 안에서는 없음", () => {
  for (const ua of [ANDROID, PC, IPHONE, MAC]) assert.equal(showDownloadEntry({ua}), true, ua);
  assert.equal(showDownloadEntry({ua: APP}), false, '폰 앱 안');
  for (const ua of [PC, IPHONE, ANDROID]) assert.equal(showDownloadEntry({ua, standalone: true}), false, `설치한 창 안: ${ua}`);
});

test('계정 메뉴에 [PC에 앱 설치]·보조 프로그램 줄이 따로 없다(안내 창 안으로 합침)', () => {
  const src = read('app/topbar-actions.js');
  assert.doesNotMatch(src, /appInstallRow|data-app-install|dataset\.appInstall|runInstall/);
  assert.doesNotMatch(src, /dataset\.appDownload='(pc|android|other)'/);
  assert.match(src, /showDownloadEntry\(\{ua:navigator\.userAgent\|\|'',standalone:isStandalone\(\)\}\)/);
  assert.match(read('app/app-download-guide.js'), /runInstall/);
});

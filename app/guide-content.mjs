// 앱 내려받기 안내(app-download-guide.js)의 글·판단 한 곳. DOM·네트워크 없음.
// HELP-쓰는법삭제(2026-12-08)로 쓰는 법을, HELP-처음안내삭제(2026-12-11 사용자 요청)로 빈 화면 처음 시작 안내 글을 없앴다. 되살리지 않는다.
// 요청 4140(2026-12-11 사용자 결정): 기기별 탭·단계 설명을 없앴다. 지금 기기 한 줄만 — 안드로이드는 내려받기 단추 하나, 윈도우(그 밖 PC)는
// [PC에 앱 설치] 단추 하나, 아이폰·맥은 '공유 → …에 추가' 한 줄. 받는 주소는 app-download.mjs, 설치 창은 pwa-install.mjs가 정한다(여기는 글만).
import {isPhoneApp} from './phone-push-model.mjs';

export const APP_GUIDE = Object.freeze({
  android: Object.freeze({action: 'android'}),
  windows: Object.freeze({action: 'install'}),
  iphone: Object.freeze({line: '공유 → 홈 화면에 추가'}),
  mac: Object.freeze({line: '공유 → Dock에 추가'}),
});
/** 지금 기기(안내 한 줄을 고른다). */
export function deviceOf(ua = '') {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  return 'windows';
}
/** 계정 메뉴(폰 [메뉴] 창·PC 계정 메뉴)에 '앱 내려받기' 줄을 둘지: 브라우저로 들어왔을 때만.
 *  이미 설치한 앱 안(폰 앱, 설치한 창 = display-mode standalone)에서는 줄이 없다(요청 4140). */
export function showDownloadEntry({ua = '', standalone = false} = {}) {
  return !isPhoneApp(ua) && !standalone;
}

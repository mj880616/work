// 앱 내려받기 기기별 안내(app-download-guide.js)의 글 한 곳. DOM·네트워크 없음.
// HELP-쓰는법삭제(2026-12-08)로 쓰는 법을, HELP-처음안내삭제(2026-12-11 사용자 요청)로 빈 화면 처음 시작 안내 글을 없앴다. 되살리지 않는다.
import {word} from './brand/brand.mjs';

// 앱 내려받기 기기별 안내(기기별 탭). android·windows의 내려받기 주소는 app-download.mjs가 정한다(여기는 글만).
export const DEVICES = Object.freeze([
  {id: 'android', label: '안드로이드'},
  {id: 'iphone', label: '아이폰'},
  {id: 'windows', label: '윈도우'},
  {id: 'mac', label: '맥'},
]);
export const APP_GUIDE = Object.freeze({
  android: {
    steps: [['아래 [안드로이드 앱 내려받기]를 눌러 받아요', ''], ["받은 파일을 열어 설치해요", "처음 한 번 '알 수 없는 앱 설치 허용'을 켜야 해요"], [word('WORK ON+ 앱을 열고 로그인해요. 업데이트는 앱이 스스로 해요'), '']],
    action: 'android',
  },
  iphone: {
    steps: [[word('사파리로 WORK ON+에 로그인해요'), ''], ['아래 [공유] → 홈 화면에 추가', ''], [word('홈 화면의 WORK ON+ 아이콘으로 열면 주소창 없이 앱처럼 열려요'), '']],
    note: word("아이폰은 '공유로 보내기'(다른 앱에서 WORK ON+로 보내기)는 아직 안 돼요."),
  },
  windows: {
    steps: [['크롬·엣지 주소창 오른쪽 설치 아이콘 → [설치]', ''], [word('바탕화면·시작 메뉴에 WORK ON+ 아이콘이 생기고, 주소창 없는 창 하나로 열려요'), ''], ['업데이트는 저절로 돼요. 따로 받을 것 없어요', '']],
    note: word("'WORK ON+ 파일 올리기'는 WORK ON+ 자체가 아니에요. [파일]에서 이 PC 폴더를 볼 때만 받아요."),
    action: 'windows',
  },
  mac: {
    steps: [['크롬: 주소창 오른쪽 설치 아이콘 → [설치]', '사파리(macOS 14 이상): 메뉴 막대 파일 › Dock에 추가'], [word('Dock·Launchpad에 WORK ON+ 아이콘이 생기고, 주소창 없는 창 하나로 열려요'), ''], ['업데이트는 저절로 돼요. 따로 받을 것 없어요', '']],
    note: word("윈도우용 'WORK ON+ 파일 올리기'는 맥에 없어요. 맥에서는 구글 드라이브에 둔 파일을 [파일]에서 봐요."),
  },
});
/** 지금 기기에 맞는 칸(먼저 열리는 탭). */
export function deviceOf(ua = '') {
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iphone';
  if (/Android/i.test(ua)) return 'android';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'mac';
  return 'windows';
}

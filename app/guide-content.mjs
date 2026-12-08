// 처음 시작 안내(조직 관리·사업 관리 빈 화면, first-use.js)와 앱 내려받기 기기별 안내(app-download-guide.js)의 글 한 곳. DOM·네트워크 없음.
// HELP-쓰는법삭제(2026-12-08 사용자 요청): 쓰는 법 화면과 본문은 없앴고, 두 기능이 함께 읽던 이 글만 제자리로 옮겨 남겼다.
import {word} from './brand/brand.mjs';

// 처음 쓰는 사람 안내(빈 화면): 기록이 하나도 없을 때만 그 화면 목록 자리에 그린다(숨김이 아니라 그리는 조건).
// steps는 [글, 예시] — 예시 이름은 지어낸 것(명진 결정 ③ '이대로').
export const FIRST_USE = Object.freeze({
  team: {
    title: word('맡은 조직별 상황을 쌓아 두는 곳이에요'),
    sub: word("지부·지회·분회처럼 내가 챙기는 조직마다 '요즘 무슨 일이 있는지'를 한 줄씩 남겨요."),
    steps: [[word('[새 담당조직]으로 조직 이름을 넣어요'), word('예: 바다지회, 들판분회')], [word('조직을 눌러 있었던 일을 한 줄씩 적어요. 날짜가 붙어 쌓여요'), word('예: 임금 교섭 3차, 사측 기본급 2% 제시')], [word("[전체 표]에서 모든 조직의 이번 주를 한눈에 보고, 주간 보고 '조직' 칸으로 모여요"), '']],
    action: word('새 담당조직'),
  },
  meetings: {
    title: word('회의·면담·집회처럼 날짜 있는 활동을 남기는 곳이에요'),
    sub: word("'사업영역'(큰 주제)별로 활동을 모아 두면, 주간 보고와 '이번 주 사업' 표가 저절로 채워져요."),
    steps: [[word('사업영역을 만들어요'), word('예: 임금 교섭, 안전 인력 확충, 조직 확대')], [word('[+ 사업 보고]로 무엇을 했나 · 결과 · 다음 할 일을 써요'), word('예: 11/18 사측 실무 교섭 — 인력 충원안 회신 요구')], [word("주간 보고 '사업' 칸과 사업영역별 진행 상황에 모여요"), '']],
    action: word('+ 사업 만들기'),
  },
});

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
    note: word("'WORK ON+ 파일 올리기' 도우미는 WORK ON+ 자체가 아니에요. [파일]에서 이 PC 폴더를 볼 때만 받아요."),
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

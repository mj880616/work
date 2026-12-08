// HELP-메뉴안쓰는법 · HELP-처음쓰는사람안내(명진 확정 11/16 10:18 "모두 추천대로", 시안 docs/design/mockups/help-howto.html · help-first-use.html):
// '쓰는 법' 글의 유일한 원본. 쓰는 법 화면(help.js), 조직 관리·사업 관리·브리핑 룸의 빈 화면 안내(first-use.js), 앱 내려받기 안내
// (app-download-guide.js)가 모두 여기서 읽는다(두 벌 쓰지 않음). DOM·네트워크 없음.
// 메뉴 이름은 menu-model.mjs의 label을 그대로 읽어, 메뉴 이름이 바뀌면 쓰는 법 글도 같이 바뀐다(tests/help-content.test.mjs가 묶음).
// 화면 그림(shots)은 지어낸 자료로 띄운 화면이다(공개 저장소 — 실제 사람·노조 이름·업무 내용 금지, tests/app-e2e/help-shots/capture.mjs).
import {labelOf, viewLabel, featureOfView} from './menu-model.mjs';
import {word} from './brand/brand.mjs';
import {TABS} from './org-biz-tabs.mjs';

export const CONTACT = 'nojoplus.com@gmail.com';
export const PRIVACY_URL = 'https://work.bokdoong.com/work/about/privacy/';
export const TERMS_URL = 'https://work.bokdoong.com/work/about/terms/';
// 2026-11-23 명진 확정 문장(AGENTS.md 3절 '남의 기록 안 보기')을 그대로. 첫 줄은 '내 기록은 누가 보나' 줄의 한 문장(lead),
// 나머지 두 줄은 펼친 상자(help.js privacyNodes — 첫 줄을 상자에 또 쓰지 않는다). 처리방침·소개 페이지(about/)도 같은 문장.
export const PRIVACY_LINES = Object.freeze([
  '내가 기록한 내용은 운영자가 볼 수 없습니다.', // ui-words-ok 명진 확정 문장 그대로(11/23 15:53, 처리방침·소개와 같은 문장)
  '운영자에게 제공되는 정보: 이메일주소, 가입일, 마지막 사용 시각.',
  '제공되지 않는 정보: 유저가 기록·업로드한 정보.',
]);

// 쓰는 법 목차 묶음(시안 결정 ① '많이 쓰는 곳' 먼저). 운영자 묶음은 서버 기능 목록에 있는 메뉴만 줄이 생긴다.
export const GROUPS = Object.freeze([
  {id: 'main', label: '많이 쓰는 곳', topics: ['team', 'meetings', 'brief']},
  {id: 'common', label: '어디서나', topics: ['basics']},
  // S71-61 HWP-노트안으로: HWP 편집은 노트 안 화면이라 쓰는 법도 노트 바로 아래 줄.
  {id: 'daily', label: '매일', topics: ['home', 'basket', 'calendar', 'note', 'hwp', 'reading']},
  {id: 'docs', label: '자료', topics: ['library', 'files', 'photos', 'outside', 'recs']},
  {id: 'operator', label: '운영자', topics: ['calls', 'telegram', 'arsenal', 'blog']},
  {id: 'account', label: '계정', topics: ['profile', 'appdl', 'privacy']},
]);

// 메뉴가 아닌 쓰는 법 줄(계정 칸)의 이름. 메뉴 줄 이름은 menu-model.mjs에서 읽는다.
// NAV-조직사업합침(2026-11-28): 조직 관리·사업 관리는 메뉴가 아니라 [조직·사업] 안 큰 탭이라 줄 이름은 큰 탭 이름(org-biz-tabs.mjs, 고친 이름 이어짐).
const tabName = id => word(TABS.find(tab => tab.id === id).text, 'tab');
const OWN_LABELS = Object.freeze({basket: '잊지 말기', team: tabName('team'), meetings: tabName('meetings'), basics: '공통 동작', hwp: 'HWP 편집', profile: '내 프로필', appdl: '앱 내려받기', privacy: '내 기록은 누가 보나'}); // hwp: S71-61부터 메뉴가 아님(노트 안). basket: NAV-잊지말기메뉴뺌부터 메뉴가 아님(홈 줄)

// 줄마다: short(목차 한 줄) · lead(한 문장) · when(이럴 때 쓰세요) · steps(따라하기 1~4줄) · notes(알아 둘 것) · extra(서버 기능 목록에 그 기능이 있을 때만 보이는 알아 둘 것)
// · links(다른 메뉴와 이어지는 곳) · shots(화면 그림: app/help-shots/<file>, alt, h=그림 높이(폭은 390)) · open(이 메뉴 열기 — 라우터 화면 이름, note는 노트 쪽).
// HELP-내용새로(S71-33, 2026-11-26): 지금 앱(머리 한 줄·줄 밀기·전체 검색 등)에 맞춰 다시 썼다. 화면 그림은 지어낸 자료로 띄운 화면을
// tests/app-e2e/help-shots/capture.mjs가 찍는다(실제 화면·자료 아님). 그림이 바뀌면 그 스크립트를 다시 돌린다.
const shot = (file, alt, h = 720) => ({file, alt, h});
const SWIPE_NOTE = '폰에서 줄을 왼쪽으로 밀면 그 줄 메뉴, 오른쪽으로 밀면 여러 개를 선택해요.';
const TOPICS = {
  team: {
    short: word('맡은 조직별 상황을 쌓아 두기'),
    lead: word('맡은 조직별 상황을 쌓아 두는 곳이에요.'),
    when: [word('지회장과 통화하고 "단체협약 갱신 앞둠"을 남겨 둘 때'), word('주간 보고 쓰기 전에 조직별 이번 주를 훑을 때')],
    steps: [word("⋯ 메뉴 '새 담당조직'으로 조직 이름을 직접 넣어요."), word('조직을 누르고 있었던 일을 한 줄씩 적어요. 날짜가 붙어 쌓여요.'), word('[전체 표]에서 모든 조직의 이번 주 상황을 한눈에 봐요.'), word('이름 바꾸기·보관·삭제는 조직을 열고 맨 위 ⋯에서 해요.')],
    notes: [word('목록 줄을 끌어 순서와 묶음을 바꿔요.'), word('조직 기록 줄을 왼쪽으로 밀면 [수정]·[삭제]가 나와요.')],
    links: [[word('조직 관리 기록'), word("주간 보고 '조직' 칸")], ["홈 '잊지 말기'", word('조직을 선택하면 그 조직 기록으로')]],
    shots: [shot('team.webp', word('조직 관리 화면: 예시 이름 세 개가 묶음별로 놓인 목록'))],
    open: 'team',
  },
  meetings: {
    short: word('사업영역별 회의·활동 기록'),
    lead: word('회의·면담처럼 날짜 있는 활동을 남기는 곳이에요.'),
    when: [word('면담을 마치고 결과와 다음 할 일을 남길 때'), word("주간 보고 '사업' 칸을 채우기 전에 이번 주 활동을 볼 때")],
    steps: [word("맨 윗줄 [+] › 사업영역 관리에서 '사업영역'(큰 주제)을 만들어요."), word('[+] › 새 사업 보고로 무엇을 했나 · 결과 · 다음 할 일을 써요. 녹음도 [+]에서 시작해요.'), word('주간 보고 상자의 ‹ ›로 주를 넘기며 그 주 활동을 봐요.'), word('맨 윗줄 [전체 ▾]에서 사업영역 하나만 선택해 볼 수 있어요.')],
    links: [[word('사업 보고'), word("주간 보고 '사업' 칸")], [word('사업 보고의 다음 할 일'), '일정 › 할 일']],
    shots: [shot('meetings.webp', word('사업 관리 화면: 맨 윗줄 [전체 ▾]와 주 넘기기, 이번 주 주간 보고 상자, 예시 회의 기록'))],
    open: 'meetings',
  },
  brief: {
    short: '자료마다 요약 노트 모아 두기',
    lead: "자료의 요약은 노트예요. 노트의 '자료 요약' 폴더에 모이고, 폴더를 만들어 나눌 수 있어요.",
    when: ['긴 자료를 읽고 내 말로 요약해 둘 때', '자료마다 요약을 한곳에 모아 두고 다시 찾아볼 때'],
    steps: ['업무 자료의 줄 ⋯에서 [요약 ›]을 누른 뒤 [직접 쓰기]를 눌러요. 그 자료를 원문으로 연결한 빈 노트가 열려요. [받기]를 누르면 AI가 요약을 노트로 만들어 줘요.', '노트에 요약을 써요. 노트 맨 위 [원문 열기]를 누르면 원래 자료가 열려요.', '이미 쓴 요약은 줄 ⋯의 [요약 보기]로 다시 열어요.'],
    notes: ['메뉴 [파일] › [자료 요약]을 누르면 노트의 자료 요약 폴더가 열려요.', '요약 노트는 다른 노트와 같아요. 폴더·휴지통·밑줄·글자 크기를 그대로 써요.', '자료를 삭제해도 노트는 그대로 남고, 맨 위 줄에 원문이 없다고 알려 줘요.'],
    links: [['자료 요약', "노트의 '자료 요약' 폴더"]],
    shots: [],
    open: 'brief',
  },
  basics: {
    short: '찾기·줄 밀기·메뉴 수정',
    lead: '어느 메뉴에서나 같은 방법으로 찾고, 밀고, 옮겨요.',
    steps: ['홈 맨 위 돋보기는 전체 검색이에요. 띄어쓰기가 달라도, 비슷한 말로도 찾고, 결과를 누르면 그 기록 원문이 열려요.', "다른 메뉴의 돋보기는 그 메뉴 안에서만 찾아요(예: '노트에서 찾기').", SWIPE_NOTE + ' 오른쪽 밀기는 [전체 선택]·[삭제]로 한 번에 정리해요.', '메뉴 순서·하단바·메뉴 이름은 계정 › 메뉴 수정에서 바꿔요.'],
    notes: ['전체 검색에 질문처럼 쓰면 [WORK ON+에 물어보기]로 내 기록에서 답을 찾아요.', '폴더·목록 줄은 끌어서 옮겨요. 끄는 동안 칸 끝에 대면 저절로 굴러가요.', 'PC는 빈 곳을 오른쪽 클릭하면 그 화면 메뉴가 떠요.'],
    shots: [shot('swipe-left.webp', '줄을 왼쪽으로 민 모습: 줄 오른쪽에 [보류로]·[수정]·[삭제] 칸', 300), shot('swipe-right.webp', '줄을 오른쪽으로 민 모습: 목록 위에 [전체 선택]·[삭제] 줄', 300)],
  },
  reading: {
    short: '나중에 읽을 글 모아 두기',
    lead: '나중에 읽을 글을 모아 두고, 원문 사본에 밑줄과 메모를 남기는 곳이에요.',
    when: ['글을 보다가 지금은 못 읽고 나중에 읽고 싶을 때', '읽은 글의 중요한 문장을 노트로 옮겨 둘 때'],
    steps: ['맨 윗줄 돋보기 오른쪽 [+]에 글 주소를 넣거나, 폰에서 [공유] › WORK ON+ 저장한 글을 눌러요.', '글을 선택하고 색을 눌러 형광펜으로 칠하거나 [메모]를 남겨요. 메모는 그 문단 아래 한 줄로 보여요.', '[밑줄을 노트로]로 밑줄 문장과 출처를 노트 하나로 보내요.', '폴더로 묶어 둬요. 넓은 화면은 왼쪽 폴더로 끌어 옮기고, 폰은 ⋯ [폴더로 옮기기]를 눌러요.'],
    notes: ['원문 사본을 받아 둬요. 원래 페이지가 바뀌거나 사라져도 사본은 남아요.', '로그인이 필요한 글·유료 글은 공개된 앞부분만 받아 와요. 원래 페이지 링크는 늘 보여요.', SWIPE_NOTE],
    links: [['저장한 글 밑줄', '노트 › 밑줄'], ['[사업에 연결]', word('사업영역')]],
    shots: [shot('reading.webp', '저장한 글 화면: 예시 글 세 줄과 아래 [전체 · 안 읽음 · 밑줄 · 메모]')],
    open: 'reading',
  },
  home: {
    short: '오늘 일정·할 일·잊지 말 것을 한 화면에',
    lead: '오늘 할 일과 일정, 남겨 둔 기록을 한 화면에서 보는 업무일지예요.',
    steps: ['입력칸에 떠오른 것을 바로 적어요. [잊지 말기 ▾]를 눌러 할 일로 남길 수도 있어요.', word('[하루 | 주간 보고]로 오늘 하루와 이번 주를 바꿔 봐요.'), '‹ ›로 날짜를 넘기면 그날 기록이 그대로 보여요.', '맨 위 돋보기(전체 검색)로 모든 메뉴의 기록을 한 번에 찾아요.'],
    shots: [shot('home.webp', '홈 화면: 날짜 줄, 오늘 일정·오늘 할 일·오늘 한 일 칸, 아래 입력칸')],
    open: 'home',
  },
  basket: {
    short: '떠오른 것을 바로 적어 두는 곳',
    lead: '떠오른 것·받은 연락·잊지 말 것을 바로 적어 두는 곳이에요.',
    steps: ['아래 입력칸에 한 줄로 적고 [추가]를 눌러요. 사진·파일도 붙일 수 있어요.', word('줄 ⋯에서 할 일로·노트로·사업 보고로 옮기기를 눌러 다른 곳으로 보내요.'), '맨 윗줄 [처리 전 ▾]에서 처리 전·보냄·이미 함·무시를 바꿔 봐요.', '↻(최신화)를 누르면 AI가 최근 기록에서 잊지 말 것을 다시 찾아요.'],
    notes: ['메뉴에는 없어요. 홈 맨 아래 [잊지 말기 ›] 줄로 들어가요(폰은 잊지 말기가 있을 때 아래 메뉴 바로 위 얇은 줄도 생겨요).', word('담당조직이나 사업영역을 선택하면 그 기록에도 같이 쌓여요.'), '폰에서 줄을 왼쪽으로 밀면 [보류로]·[수정]·[삭제], 오른쪽으로 밀면 여러 개를 선택해요.'],
    shots: [shot('basket.webp', '잊지 말기 화면: 맨 윗줄 [처리 전 ▾]·최신화, 예시 메모 세 줄, 아래 입력칸')],
    open: 'basket',
  },
  calendar: {
    short: '구글 캘린더·할 일·하루 기록',
    lead: '구글 캘린더 일정, 구글 할 일, 하루 기록을 한 메뉴에서 봐요.',
    steps: ['아래 [달력 | 할 일 | 하루 기록]으로 바꿔요.', '[달력]에서 [+]나 빈 칸을 눌러 일정을 더해요. 구글 캘린더에 바로 저장돼요.', '[할 일]은 구글 할 일과 같은 목록이에요. 마감일을 정하면 달력에도 보여요.', '[하루 기록]에는 그날 사진과 짧은 글을 남겨요.'],
    notes: ['맨 윗줄 [구글 캘린더 ▾]에서 보일 캘린더를 정해요.', '달력은 목록·주간·월간 보기로 바꿔 봐요.', '폰에서 할 일 줄을 왼쪽으로 밀면 [완료]·[수정]·[삭제]가 나와요.'],
    shots: [shot('calendar.webp', '일정 화면: 날짜별 일정 목록과 아래 [달력 | 할 일 | 하루 기록]')],
    open: 'calendar',
  },
  note: {
    short: '길게 쓰는 글, 폴더·밑줄·태그',
    lead: '회의 메모·초안처럼 길게 쓰는 글을 모아 두는 곳이에요.',
    steps: ['입력칸에 바로 써요(폰은 아래, 넓은 화면은 목록 위). 쓰는 동안 저절로 저장돼요.', '아래 [폴더 · 목록 · 보드 · 태그 · 메모 · 달력]으로 보기를 바꿔요.', '글자를 선택해 밑줄을 그어 두면 나중에 모아 봐요. 체크 칸은 구글 할 일과 이어져요.', '노트 ⋯ [공유 링크 만들기]로 밖의 사람에게 링크로 보여 줘요. 넣은 사진도 함께 보여요.'],
    notes: ['[넣기] › [문서 스캔]으로 종이 문서를 찍어 바르게 펴서 넣어요.', '폰에서 줄을 왼쪽으로 밀면 [옮기기]·[수정]·[삭제], 오른쪽으로 밀면 여러 개를 선택해요.', '폰 앱에서는 다른 앱의 [공유] › WORK ON+ 노트로 보내기로 글·사진·파일을 ‘공유한 글’ 폴더에 새 노트로 넣어요.'],
    shots: [shot('note.webp', '노트 화면: 폴더 보기와 아래 입력칸, 보기 바꾸는 줄')],
    open: 'note',
  },
  library: {
    short: '문서를 내 구글 드라이브에 정리',
    lead: '문서를 내 구글 드라이브에 올리고 폴더·종류별로 정리하는 곳이에요.',
    steps: ['맨 윗줄 [+]로 파일을 올려요. 끌어다 놓아도 되고, ⋯ › 폴더째 업로드도 있어요.', word('담당조직·사업영역을 붙여 두면 그 화면에서도 보여요.'), "구글 드라이브 'WORK ON+ › 자료실'에 넣은 파일은 업무 자료를 열 때 저절로 들어와요.", '자료 ⋯에서 [요약 받기]를 누르면 자료 요약으로 가요.'],
    notes: ['폰에서 줄을 왼쪽으로 밀면 [옮기기]·[이름 바꾸기]·[삭제]가 나와요.', 'PC는 빈 곳을 오른쪽 클릭하면 [새 폴더] 같은 메뉴가 떠요.'],
    shots: [shot('library.webp', word('업무 자료 화면: 최근 올린 파일과 사업영역별 폴더'))],
    open: 'library',
  },
  files: {
    short: '원드라이브·구글 드라이브 파일 보기',
    lead: '원드라이브와 구글 드라이브의 파일을 한 화면에서 보고 옮기는 곳이에요.',
    steps: ['처음 한 번 [원드라이브 연결]·[구글 드라이브 연결]을 눌러요.', '폴더를 눌러 들어가고, 파일을 눌러 봐요.', '파일 ⋯(PC는 오른쪽 클릭)에서 받기·공유·클라우드에 복사·업무 자료로 보내기를 해요.'],
    notes: ['폰에서 줄을 왼쪽으로 밀면 [옮기기]·[이름 바꾸기]·[삭제]가 나와요.', '폴더를 왼쪽 끝에서 오른쪽으로 밀면 한 단계 위로 가요.'],
    shots: [shot('files.webp', '파일 화면: 원드라이브 예시 폴더 안 파일 세 개')],
    open: 'files',
  },
  photos: {
    short: '폰·구글 드라이브 사진 모아 보기',
    lead: '폰과 구글 드라이브에 있는 사진을 모아 보는 곳이에요.',
    steps: ['폰 앱에서는 폰 사진, 브라우저에서는 구글 드라이브 사진이 보여요.', '맨 윗줄 [사진 ▾]에서 달력·폴더·앨범·휴지통으로 바꿔 봐요.', '사진을 길게 눌러 여러 장을 선택해요.', '사진 ⋯에서 [하루 기록에 넣기]를 눌러요.'],
    extra: [{feature: 'photo_content', text: '사진 속 내용 낱말(예: 바다, 회의실)로도 찾아요. 그렇게 찾은 사진에는 설명 표시가 붙어요.'}],
    shots: [shot('photos.webp', '사진 화면: 찍은 날별로 묶인 예시 사진 칸')],
    open: 'photos',
  },
  hwp: {
    short: '한글 파일을 열어 수정·저장',
    lead: '한글(HWP) 파일을 브라우저에서 열어 수정하고 저장하는 곳이에요. 노트 안에 있어요.',
    steps: ['노트 화면 ⋯ › [HWP 편집]으로 열어요. 업무 자료·파일에서 한글 파일 [수정]을 눌러도 여기로 열려요.', '[파일 ▾] › [파일 선택]으로 한글 파일을 열고 글을 수정해요.', '노트 ⋯ › [이 노트를 HWP로]를 누르면 그 노트 글로 서식 문서를 만들어요.', '[저장 ▾]에서 [내 기기에 저장]하거나 [업무 자료에 업로드]를 눌러요.'],
    shots: [shot('hwp.webp', 'HWP 편집 화면: 맨 위 [파일 ▾]·[저장 ▾]과 빈 문서')],
    open: 'hwp',
  },
  outside: {
    short: '기사·성명 읽기, 저장·밑줄',
    lead: '노동·공공 관련 기사와 성명을 모아 읽는 곳이에요.',
    steps: ['아래 [전체 · 사회운동 · 언론 · 밑줄 · 메모]를 넘기며 글을 봐요. 첫 줄 [새 글 N]은 오늘 들어온 글이에요.', '필요한 글은 [저장]해 저장한 글에 모으고, 문장에 밑줄을 그어 둬요.', '안 볼 글은 [숨기기], 숨긴 글은 ⋯ [숨긴 글]에서 다시 보이게 해요.', '맨 윗줄 [매체 ▾]에서 매체를 선택해 봐요.'],
    notes: ['폰에서 줄을 왼쪽으로 밀면 [저장]·[숨기기], 오른쪽으로 밀면 여러 개를 선택해요.'],
    shots: [shot('outside.webp', '읽을 거리 화면: 날짜별 예시 기사 목록과 아래 보기 바꾸는 줄')],
    open: 'outside',
  },
  recs: {
    short: '하루 추천 글, 좋아요·별로예요',
    lead: '읽을 거리에서 내 취향에 맞을 만한 글을 하루 10~20개 추천해 주는 곳이에요.',
    steps: ['제목을 누르면 읽을 거리에서 그 글이 열려요. 줄 아래 흐린 글자는 그 글을 추천한 까닭이에요.', '줄 오른쪽 끝 [좋아요]·[별로예요]를 눌러 알려 주면 다음 추천에 반영돼요. 다시 누르면 취소돼요.', '위 날짜에서 지난 추천을 보고, [하루 개수]에서 10·12·15·20개 중 하나를 선택해요.'],
    notes: ['[관심 키워드]를 펼치면 추천에 쓰는 주제를 더하거나 뺄 수 있어요.'],
    open: 'recs',
  },
  calls: {
    short: '통화 기록과 요약',
    lead: '통화 기록과 요약을 모아 보는 운영자 메뉴예요.',
    steps: ['통화 줄을 누르면 요약과 원문이 보여요.', '통화에서 나온 일은 할 일이나 잊지 말기로 보내요.'],
    shots: [shot('calls.webp', '통화 화면: 날짜별 예시 통화 줄')],
    open: 'calls',
  },
  telegram: {
    short: '텔레그램 방 소식 모아 보기',
    lead: '텔레그램 방 소식을 모아 보는 운영자 메뉴예요.',
    steps: ['[날짜별 | 방별]로 바꿔 봐요. 방을 누르면 그 방 소식만 보여요.', '보낸 사람을 눌러 그 사람 소식만 봐요.', '폰에서 줄을 왼쪽으로 밀면 [폴더로]·[보관]이 나와요.'],
    shots: [shot('telegram.webp', '텔레그램 소식 화면: 날짜별 예시 방 소식')],
    open: 'telegram',
  },
  arsenal: {
    short: '경기 기록 보기',
    lead: '경기 기록을 보는 운영자 메뉴예요.',
    steps: ['맨 위에서 시즌·대회를 선택하고, 경기를 눌러 기록과 메모를 봐요.'],
    open: 'arsenal',
  },
  blog: {
    short: '노트를 블로그에 올려 주소로 보기',
    lead: '노트에서 쓴 글을 게시판별로 모아 bokdoong.com에서 누구나 볼 수 있게 하는 운영자 기능이에요.',
    steps: ['내 프로필 › 블로그에서 블로그를 켜고 게시판을 만들어요.', '노트 ⋯의 [블로그에 게시]에서 게시판을 선택해 올려요. 올리는 순간의 노트 내용이 공개돼요.', '노트를 수정한 뒤 [다시 게시]로 공개 글을 바꾸고, [공개 끄기]로 내려요. 노트는 그대로 남아요.'],
    notes: ['공개 글의 사진은 위치 정보가 빠진 채 올라가요. 첨부 파일은 공개되지 않아요.'],
    open: 'blog',
  },
  profile: {
    short: '이름·폰 알림·구글 연결',
    lead: '내 이름·폰 알림·구글 드라이브 연결·백업을 정하는 곳이에요.',
    steps: ['기본 정보에 이름을 적어요. 닉네임을 써도 돼요.', '폰 알림을 켜면 일정·할 일 알림을 받아요.', '구글 드라이브 연결 상태를 보고, 내 기록 백업을 받아요.', '메뉴 순서와 메뉴 이름은 계정 › 메뉴 수정에서 바꿔요.'],
    shots: [shot('profile.webp', '내 프로필 화면: 기본 정보 칸과 아래 설정 상자들')],
    open: 'profile',
  },
  appdl: {
    short: '폰·PC·맥에서 앱처럼 쓰기',
    lead: '쓰는 기기를 선택하면 앱처럼 쓰는 방법이 나와요.',
  },
  privacy: {
    short: '운영자가 보는 것과 안 보는 것',
    lead: PRIVACY_LINES[0],
  },
};

// NAV-파일·읽기합침: 하위 줄(업무 자료·읽을 거리·저장한 글·아스날)·내 프로필 줄(통화·텔레그램 소식) 화면은 메뉴 칸이 아니라 그 줄 이름(viewLabel)·기능 키(featureOfView).
const FEATURE = {get: id => featureOfView(id)};
export const topicLabel = id => OWN_LABELS[id] || labelOf(id) || viewLabel(id);
/** 쓰는 법 줄 하나(없는 이름이면 null). */
export function topic(id) {
  const t = TOPICS[id];
  return t ? {id, label: topicLabel(id), feature: FEATURE.get(id) || null, ...t} : null;
}
export const TOPIC_IDS = Object.freeze(Object.keys(TOPICS));
/**
 * 그 사람에게 보일 목차. features = 서버 기능 목록(app_my_features). 목록이 아니면(아직 못 읽음) 운영자 기능 메뉴 줄은 넣지 않는다 —
 * 다른 사람 쓰는 법에 운영자 메뉴 줄이 잠깐이라도 생기지 않게. 빈 묶음은 빠진다.
 */
export function helpGroups(features) {
  const have = new Set(Array.isArray(features) ? features : []);
  return GROUPS.map(g => ({id: g.id, label: g.label, topics: g.topics.map(topic).filter(t => t && (!t.feature || have.has(t.feature)))}))
    .filter(g => g.topics.length);
}
/** 알아 둘 것: 모두에게 보이는 줄 + 그 사람 서버 기능 목록에 기능이 있을 때만 보이는 줄(extra). 목록을 못 읽었으면 extra는 넣지 않는다. */
export function notesFor(t, features) {
  const have = new Set(Array.isArray(features) ? features : []);
  return [...(t?.notes || []), ...(t?.extra || []).filter(x => have.has(x.feature)).map(x => x.text)];
}
/** 그림 주소(app/help-shots/). */
export const shotUrl = file => new URL(`./help-shots/${file}`, import.meta.url).href;
/** 찾기: 이름·한 줄·설명·따라하기 글에 낱말이 모두 들어 있는 줄만. */
export function matchTopic(t, query) {
  const words = String(query || '').trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const text = [t.label, t.short, t.lead, ...(t.when || []), ...(t.steps || []), ...(t.notes || [])].join(' ').toLowerCase();
  return words.every(w => text.includes(w));
}

// 처음 쓰는 사람 안내(빈 화면, 시안 help-first-use.html ①②③): 기록이 하나도 없을 때만 그 화면 목록 자리에 그린다(숨김이 아니라 그리는 조건).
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

// 앱 내려받기 기기별 안내(시안 ④). android·windows의 내려받기 주소는 app-download.mjs가 정한다(여기는 글만).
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

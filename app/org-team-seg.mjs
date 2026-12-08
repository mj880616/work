// 조직 관리 [목록|전체 표]의 글자·모양 정의 한 곳(org-overview.js가 그리고, org-biz-tabs.js가 같은 폭의 자리 표시를 앱 머리 줄에 미리 둔다).
// V90-TB2(2026-12-08, AGENTS 4절 '화면은 열 때 한 번에 최종 모양'): 폰·폴드(~760px)의 [목록|전체 표]는 org-overview.js가 늦게 들어오는 모듈이라(조직 목록을 받은 뒤)
// 들어오기 전까지 머리 줄의 찾기 칸이 넓었다가 좁아졌다. 자리 표시는 같은 글자·같은 부품(.ds-seg-sm)이라 폭이 같고 보이지 않으며(visibility:hidden, 눌리지 않음),
// 진짜 탭이 머리 줄로 들어오는 바로 그때 org-overview.js placeTabs가 치운다(보이는 때는 topbar-actions.css .screen-seg-hold). 글자는 word()로 고친 이름을 따른다.
import {word} from './brand/brand.mjs';

/** 진짜 [목록|전체 표] 줄(상태 주인은 org-overview.js — st.view, 누르기·키보드). */
export const teamSegHtml = () => word('<div id="soTeamTabs" class="so-team-tabs ds-seg" role="tablist" aria-label="조직 관리 보기"><button type="button" role="tab" class="so-team-tab ds-seg-btn" data-so-view="list" aria-selected="true" tabindex="0">목록</button><button type="button" role="tab" class="so-team-tab ds-seg-btn" data-so-view="table" aria-selected="false" tabindex="-1">전체 표</button></div>');
/** 같은 폭의 자리 표시(폰·폴드 머리 줄). 읽는 이에게도 눌러서도 안 보인다(aria-hidden·inert·visibility:hidden). 칸 글자·클래스는 위와 같다. */
export const teamSegHoldHtml = () => word('<div class="screen-seg-hold ds-seg ds-seg-sm" aria-hidden="true" inert><button type="button" class="so-team-tab ds-seg-btn" tabindex="-1" aria-selected="true">목록</button><button type="button" class="so-team-tab ds-seg-btn" tabindex="-1" aria-selected="false">전체 표</button></div>');

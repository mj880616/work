// HOME-잊지말기한줄(2026-11-29 사용자 결정 시안 B, docs/design/approved/home-forget-line.md):
// 홈 '오늘 할 일' 칸 맨 아래, 가는 줄 하나 뒤 흐린 작은 한 줄 — 왼쪽 작은 주황 점 + '잊지 말기 n', 오른쪽 '›'. 줄 전체가 눌리고 누르면 잊지 말기 화면.
// 0이면 줄을 만들지 않는다(자리도 없음). 숫자의 주인은 home-asks.js 하나(하단바 점·PC 메뉴 숫자와 같은 값), 칸에 붙이는 곳은 칸 주인 journal.js 하나.
// 모양은 journal.css '.journal-forget-line'(--ds-* 크기만, 굵은 글자 없음).
// HOME-잊지말기줄하단(2026-11-30 사용자 결정): 폰 틀(760px 이하)에서는 같은 요소의 자리만 CSS가 하단 탭 바로 위 얇은 줄로 옮긴다(칸 안에는 남지 않음). PC 틀은 칸 맨 아래 그대로.
// NAV-잊지말기홈맨아래(2026-11-30 23:41 사용자 결정 "잊지말기를 홈 최하단에 옮기고, 알람 있을 땐 하단바 위 얇은 바로 만들고 메뉴에선 없애기로"):
// 메뉴에는 잊지 말기 칸이 없다. 그래서 같은 부품의 둘째 쓰임 {end:true} = 홈 내용 맨 아래 '늘 있는 입구'(폰·폴드·PC 모두, 0이어도 '잊지 말기 ›').
// 첫째 쓰임(기본)은 위 그대로 '있을 때만' 줄 — 폰 틀에서는 하단 탭 위 얇은 띠(알림), PC 틀에는 맨 아래 입구가 같은 길이라 두지 않는다(journal.css).
export function forgetLine(n, {end = false} = {}) {
  const ok = Number.isInteger(n) && n >= 0;
  if (!ok || (!end && n < 1)) return null;
  const shown = n > 99 ? '99+' : String(n), has = n > 0;
  const button = document.createElement('button');
  button.type = 'button'; button.className = end ? 'journal-forget-line journal-forget-end' : 'journal-forget-line';
  if (end) button.dataset.homeForgetEnd = has ? shown : '0'; else button.dataset.homeForget = shown;
  const name = has ? `잊지 말기 ${shown}` : '잊지 말기';
  button.setAttribute('aria-label', `${name} — 잊지 말기 열기`);
  button.innerHTML = `${has ? '<span class="journal-forget-dot" aria-hidden="true"></span>' : ''}<span class="journal-forget-name">${name}</span><span class="journal-forget-go" aria-hidden="true">›</span>`;
  button.addEventListener('click', () => window.KPTURouter?.go?.('basket'));
  return button;
}

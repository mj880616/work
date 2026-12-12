// HOME-잊지말기한줄(2026-11-29 사용자 결정 시안 B, docs/design/approved/home-forget-line.md): 흐린 작은 한 줄 — 왼쪽 작은 주황 점 + '잊지 말기 n', 오른쪽 '›'.
// 줄 전체가 눌리고 누르면 잊지 말기 화면. 숫자의 주인은 home-asks.js 하나(하단바 점·PC 메뉴 숫자와 같은 값), 붙이는 곳은 칸 주인 journal.js 하나.
// 모양은 journal.css '.journal-forget-line'(--ds-* 크기만, 굵은 글자 없음).
// NAV-잊지말기홈맨아래(2026-11-30): 메뉴에는 잊지 말기 칸이 없다. 홈에 늘 있는 입구(0이어도 '잊지 말기 ›').
// HOME-오늘한장 TODAY-1(2026-12-12 사용자 결정 2·7): 입구는 '오늘 한 장' 칸 맨 끝 하나뿐이다. 옛 '할 일' 칸 맨 아래 줄·폰 하단 탭 위 띠(있을 때만 보이던 둘째 쓰임)는 없앴다(같은 길 중복).
export function forgetLine(n) {
  const ok = Number.isInteger(n) && n >= 0;
  if (!ok) return null;
  const shown = n > 99 ? '99+' : String(n), has = n > 0;
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'journal-forget-line journal-forget-end';
  button.dataset.homeForgetEnd = has ? shown : '0';
  const name = has ? `잊지 말기 ${shown}` : '잊지 말기';
  button.setAttribute('aria-label', `${name} — 잊지 말기 열기`);
  button.innerHTML = `${has ? '<span class="journal-forget-dot" aria-hidden="true"></span>' : ''}<span class="journal-forget-name">${name}</span><span class="journal-forget-go" aria-hidden="true">›</span>`;
  button.addEventListener('click', () => window.KPTURouter?.go?.('basket'));
  return button;
}

// HOME-잊지말기한줄(2026-11-29 사용자 결정 시안 B, docs/design/approved/home-forget-line.md):
// 홈 '오늘 할 일' 칸 맨 아래, 가는 줄 하나 뒤 흐린 작은 한 줄 — 왼쪽 작은 주황 점 + '잊지 말기 n', 오른쪽 '›'. 줄 전체가 눌리고 누르면 잊지 말기 화면.
// 0이면 줄을 만들지 않는다(자리도 없음). 숫자의 주인은 home-asks.js 하나(하단바 점·PC 메뉴 숫자와 같은 값), 칸에 붙이는 곳은 칸 주인 journal.js 하나.
// 모양은 journal.css '.journal-forget-line'(--ds-* 크기만, 굵은 글자 없음).
// HOME-잊지말기줄하단(2026-11-30 사용자 결정): 폰 틀(760px 이하)에서는 같은 요소의 자리만 CSS가 하단 탭 바로 위 얇은 줄로 옮긴다(칸 안에는 남지 않음). PC 틀은 칸 맨 아래 그대로.
export function forgetLine(n) {
  if (!Number.isInteger(n) || n < 1) return null;
  const shown = n > 99 ? '99+' : String(n);
  const button = document.createElement('button');
  button.type = 'button'; button.className = 'journal-forget-line'; button.dataset.homeForget = shown;
  button.setAttribute('aria-label', `잊지 말기 ${shown} — 잊지 말기 열기`);
  button.innerHTML = `<span class="journal-forget-dot" aria-hidden="true"></span><span class="journal-forget-name">잊지 말기 ${shown}</span><span class="journal-forget-go" aria-hidden="true">›</span>`;
  button.addEventListener('click', () => window.KPTURouter?.go?.('basket'));
  return button;
}

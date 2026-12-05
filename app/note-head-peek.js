// NOTE-머리줄잠깐: 폰(760px 이하) 노트 읽기 화면 맨 위 줄('‹ 노트'·제목·복사·⋯)은 글을 위로 밀어 올리는 동안만 보이고,
// 멈추고 잠깐 뒤 사라진다. 맨 위(스크롤 0)에서는 늘 보인다. 줄은 자리를 그대로 차지하므로(CSS sticky + 투명) 보이고 숨을 때 글이 움직이지 않는다.
// 키보드·보조기술: 줄 안에 초점이 있으면 숨기지 않는다(CSS :focus-within).
const PHONE = '(max-width:760px)';
export const PEEK_IDLE_MS = 900;
const TOP_SLACK = 4;

export function bindNoteHeadPeek(head) {
  if (!head || typeof window === 'undefined') return { destroy() {} };
  const phone = window.matchMedia(PHONE);
  let lastY = window.scrollY, timer = 0;
  const show = on => { head.dataset.peek = on ? 'on' : 'off'; };
  const atTop = () => window.scrollY <= TOP_SLACK;
  const settle = () => { clearTimeout(timer); timer = 0; show(atTop()); };
  function onScroll() {
    if (!phone.matches) { clearTimeout(timer); delete head.dataset.peek; lastY = window.scrollY; return; }
    const y = window.scrollY, up = y < lastY; lastY = y;
    clearTimeout(timer);
    if (atTop() || up) show(true); else show(false); // 아래로 밀 때는 숨김, 위로 밀 때만 보임
    if (!atTop()) timer = setTimeout(settle, PEEK_IDLE_MS);
  }
  function onMedia() { lastY = window.scrollY; if (phone.matches) settle(); else { clearTimeout(timer); delete head.dataset.peek; } }
  window.addEventListener('scroll', onScroll, { passive: true });
  phone.addEventListener?.('change', onMedia);
  onMedia();
  return {
    destroy() {
      clearTimeout(timer);
      window.removeEventListener('scroll', onScroll);
      phone.removeEventListener?.('change', onMedia);
      delete head.dataset.peek;
    },
  };
}

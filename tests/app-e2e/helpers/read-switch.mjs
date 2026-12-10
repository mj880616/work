// RBP1(2026-12-10 사용자 "pc에서 하단 탭을 보여주면 어떡해"): [읽기] 칸을 오가는 줄 넷 [읽을 거리 · 저장한 글 · 밑줄 · 메모]은
// 폰 틀(760px 이하)에서는 아래 막대(read-bar.js), PC 틀(761px~)에서는 왼쪽 메뉴 [읽기] 아래 줄(RLN1)이다 — PC 틀에는 아래 막대가 없다.
// 시험이 폭과 상관없이 '그 줄 넷'과 '지금 고른 칸'을 보게 하는 도우미.
const phone = page => (page.viewportSize()?.width ?? 0) <= 760;
// 줄 넷(글자 순서를 볼 때). PC는 왼쪽 하위 줄 — 좁은 PC 틀(884)에서 칸 머리가 맡아 안 보이는 첫 줄도 글자는 센다.
export const readRows = page => (phone(page)
  ? page.locator('[data-read-bar]:visible .ds-seg-btn')
  : page.locator('#appView > .app-nav [data-nav-sub="read"] .nav-sub-btn'));
// 지금 고른 칸(폰 = 막대의 눌린 칸, PC = 왼쪽 고른 줄).
export const readPicked = page => (phone(page)
  ? page.locator('[data-read-bar]:visible [aria-pressed="true"]')
  : page.locator('#appView > .app-nav [data-nav-sub="read"] .nav-sub-btn[aria-current]'));

// A29(요청 #4189, 사용자 결정 2026-12-12): 글 보기는 열 때 AI 정리(요약·시사점)를 부르지 않는다.
// 원문 칸 아래 칩 [요약]·[시사점]을 눌러야 그 칸이 펼쳐지고(처음 한 번만 서버에 묻는다) 접혀 있으면 칸이 그려지지 않는다.
// 요약·시사점 칸을 보는 시험은 이 도우미로 칩을 눌러 펼친 뒤 본다. 이미 펼쳐 있으면 누르지 않는다(다시 누르면 접힘).
// nd: 글 보기 칸(.nd) locator. parts: 'summary' | 'implications' (생략하면 둘 다).
export async function openParts(nd, ...parts) {
  for (const p of parts.length ? parts : ['summary', 'implications']) {
    const chip = nd.locator(`[data-nd-parts] [data-nd-part="${p}"]`);
    // 본문이 없어 요약하지 않는 글(열 때 이미 까닭 한 줄)은 칩이 없다 — 그 줄이 보이면 누를 것이 없다.
    const unread = nd.locator('[data-nd-summary] [data-nd-unread]');
    await chip.or(unread).first().waitFor({ state: 'visible' });
    if (!(await chip.isVisible())) continue;
    if ((await chip.getAttribute('aria-expanded')) !== 'true') await chip.click();
  }
}

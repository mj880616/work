# 보드 자리 바꾸기 (BOARD-자리바꾸기, 요청 #3675)

사용자 요청 2026-12-07 07:24(07:36 정정 시안), 사용자 결정 2026-12-09 16:21 "시안대로 확정". 결정 장부 `docs/design/standard-interactions.md` B18.
정정 시안 그림 원본은 CC 방 기록에 있고 저장소에는 없었다. 아래 두 장은 그 뜻(이슈 본문 기준)대로 다시 그린 전후 그림이다.

## 뜻

보드에서 칸 하나를 끌어 다른 칸 가운데에 놓으면 **두 칸이 자리를 서로 바꾸고, 각자에 붙어 있던 선도 맞바꿔 이어받는다.**
A 자리에 붙어 있던 선은 이제 그 자리에 온 B에, B 쪽 선은 A에 붙는다. 그래서 선은 제자리에 남고 칸만 바뀐 것처럼 보인다.

## 전 — A를 끌어 B 가운데로(B에 옅은 실선 테두리 = 자리 바꾸기 표시)

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 220" width="520" height="220" role="img" aria-label="자리 바꾸기 전: A를 끌어 B 위에 올림, B에 옅은 테두리">
  <rect width="520" height="220" fill="#f7f7f5"/>
  <g font-family="sans-serif" font-size="14" fill="#333">
    <rect x="30" y="20" width="90" height="34" rx="6" fill="#fff" stroke="#9aa"/><text x="75" y="42" text-anchor="middle">가</text>
    <rect x="400" y="20" width="90" height="34" rx="6" fill="#fff" stroke="#9aa"/><text x="445" y="42" text-anchor="middle">나</text>
    <rect x="30" y="140" width="110" height="40" rx="6" fill="#fff" stroke="#9aa" stroke-dasharray="4 3" opacity=".45"/><text x="85" y="165" text-anchor="middle" opacity=".45">A (원래 자리)</text>
    <rect x="370" y="134" width="130" height="52" rx="6" fill="#fff" stroke="#7a8fb8" stroke-opacity=".45" stroke-width="2"/><text x="435" y="165" text-anchor="middle">B</text>
    <rect x="392" y="146" width="110" height="40" rx="6" fill="#eef2fb" stroke="#5a6f9c" opacity=".9"/><text x="447" y="171" text-anchor="middle">A (끄는 중)</text>
  </g>
  <g stroke="#5a6f9c" stroke-width="1.6" fill="none">
    <path d="M75 54 L85 140"/><path d="M445 54 L435 134"/>
  </g>
  <text x="260" y="210" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#666">선: 가 — A, 나 — B</text>
</svg>

## 후 — 놓으면 A와 B가 자리를 맞바꾸고, 선은 그 자리에 온 칸이 이어받음

<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 520 220" width="520" height="220" role="img" aria-label="자리 바꾸기 뒤: A와 B 자리가 바뀌고 선은 제자리, 가 — B, 나 — A">
  <rect width="520" height="220" fill="#f7f7f5"/>
  <g font-family="sans-serif" font-size="14" fill="#333">
    <rect x="30" y="20" width="90" height="34" rx="6" fill="#fff" stroke="#9aa"/><text x="75" y="42" text-anchor="middle">가</text>
    <rect x="400" y="20" width="90" height="34" rx="6" fill="#fff" stroke="#9aa"/><text x="445" y="42" text-anchor="middle">나</text>
    <rect x="20" y="134" width="130" height="52" rx="6" fill="#fff" stroke="#9aa"/><text x="85" y="165" text-anchor="middle">B</text>
    <rect x="380" y="140" width="110" height="40" rx="6" fill="#fff" stroke="#9aa"/><text x="435" y="165" text-anchor="middle">A</text>
  </g>
  <g stroke="#5a6f9c" stroke-width="1.6" fill="none">
    <path d="M75 54 L85 134"/><path d="M445 54 L435 140"/>
  </g>
  <text x="260" y="210" text-anchor="middle" font-family="sans-serif" font-size="12" fill="#666">선: 가 — B, 나 — A (크기가 달라도 가운데 맞춤)</text>
</svg>

## 경우별 동작

| 경우 | 동작 |
| --- | --- |
| 칸 하나를 다른 칸 **가운데**에 놓음 | 자리 바꾸기(두 칸 자리 + 붙은 선 맞바꿈) |
| 빈 곳에 놓음 | 지금처럼 옮기기(다른 칸·선 끝 그대로) |
| 생각 지도 가지 칸의 **위·아래 끝**에 놓음 | 지금처럼 그 앞·뒤 형제로(B6) |
| 크기가 다른 두 칸 | 가운데 맞춤으로 자리 바꿈 |
| 가지(부모 있는) 상자끼리 | 부모·순서·쪽·손으로 둔 표시를 맞바꿈, 아래 가지는 자리를 따라 맞바꿈(서로 부모·자식이던 짝도 같은 규칙, 고리 없음) |
| 떠 있는(뿌리) 상자 ↔ 노트·사진·파일 카드 | 자리 바꾸기, 아래 가지도 자리를 따라 맞바꿈 |
| 가지 상자 ↔ 카드 | 자리 바꾸기 안 함(카드는 가지 자리로 갈 수 없음) — 예전처럼 카드 아래 가지로 붙음 |
| 여러 개 고른 채 끌기 | 자리 바꾸기 안 함 — 지금처럼 함께 옮기기 |
| 묶음(가지째 끌기) | 끄는 칸 하나만 자리를 바꾸고, 그 아래 가지는 원래 자리에 남아 새로 온 칸 아래로(선 맞바꿈) |
| 선 끝 '테두리 위 자리'(비율)·변·휘기·색·글자 | 그대로 이어받음(끝 id만 바뀜) |
| 바꾼 뒤 같은 방향·같은 두 끝 선이 둘이 되는 짝(X→A·X→B, A→B·B→A) | 그 짝은 그대로 둠(서버 unique, 보이는 모양은 같음) |
| 되돌리기·다시 실행 | Ctrl+Z 한 번에 자리·가지·선 모두 처음으로, Ctrl+Y로 다시(B12 기록 '자리 바꾸기') |
| 저장 | 서버(상자 줄·카드 자리·선 끝 칸). 기기 저장 없음, 새로고침 뒤 유지 |

// 옷장 시트 그림에서 옷과 떨어진 작은 덩어리(별 표시 등)의 알파를 0으로 만드는 계산(화면 없음, 제자리 수정).
// 알파 > 문턱값인 칸을 8방향으로 이어 덩어리로 나눠, 가장 큰 덩어리와 그 넓이의 ratio 이상인 덩어리(양쪽이 떨어진 신발 한 켤레 등)만 남긴다.
// 남긴 덩어리에 이어진 옅은 가장자리(알파 ≤ 문턱값)는 지키고, 지운 덩어리 둘레의 옅은 번짐은 함께 지운다. 재귀 없음·타입 배열.
// 별 표시는 반투명이고 옷은 불투명이라, 덩어리는 짙은 칸(알파 > solid)으로 나눈다. 별이 옷에 닿아 있어도 옷 밖으로 나온 반투명한 부분은 빠진다(옷 위에 겹친 부분은 그대로).
// 전체가 비치는 옷처럼 짙은 칸이 적은 그림은 옅은 문턱(threshold)으로 나눠 떨어진 조각만 뺀다.
// 배경이 안 뚫린 그림(투명한 칸이 거의 없음)이거나 지울 것이 없으면 아무것도 바꾸지 않는다. 지운 칸 수를 돌려준다.
export function cutoutRgba(data, width, height, {threshold: thin = 24, solid = 160, ratio = 0.03, minClear = 0.02, fringe = 6} = {}) {
  const n = width * height;
  if (!n || data.length < n * 4) return 0;
  let clear = 0, dense = 0;
  for (let i = 0; i < n; i++) { const a = data[i * 4 + 3]; if (a <= thin) clear++; else if (a > solid) dense++; }
  if (clear < n * minClear) return 0;
  const soft = dense >= (n - clear) * 0.8, threshold = soft ? solid : thin, reach = soft ? 3 : fringe;
  const label = new Int32Array(n), stack = new Int32Array(n), areas = [0];
  let max = 0;
  const neighbors = (p, visit) => {
    const x = p % width, y = (p - x) / width;
    for (let dy = -1; dy <= 1; dy++) {
      const yy = y + dy; if (yy < 0 || yy >= height) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const xx = x + dx; if (xx < 0 || xx >= width) continue;
        visit(yy * width + xx);
      }
    }
  };
  for (let s = 0; s < n; s++) {
    if (label[s] || data[s * 4 + 3] <= threshold) continue;
    const id = areas.length; let top = 0, area = 0;
    stack[top++] = s; label[s] = id;
    while (top) {
      const p = stack[--top]; area++;
      const x = p % width, y = (p - x) / width, x0 = x > 0 ? -1 : 0, x1 = x < width - 1 ? 1 : 0;
      for (let yy = y > 0 ? -1 : 0, ye = y < height - 1 ? 1 : 0; yy <= ye; yy++) {
        for (let xx = x0, q = p + yy * width + x0; xx <= x1; xx++, q++) if (!label[q] && data[q * 4 + 3] > threshold) { label[q] = id; stack[top++] = q; }
      }
    }
    areas.push(area); if (area > max) max = area;
  }
  if (!max) return 0;
  const floor = max * ratio;
  let drop = 0; for (let i = 1; i < areas.length; i++) if (areas[i] < floor) drop++;
  if (!drop && !soft) return 0;
  // 옅은 가장자리: 옅은 칸(0 < 알파 ≤ 문턱값)만 훑는다. 덩어리에 닿은 옅은 칸에서 fringe 칸 안까지 이어 붙이고,
  // 남긴 덩어리 쪽이 먼저 차지한다(claimed 1). 남은 옅은 칸 중 지운 덩어리에서 이어진 것만 지운다(claimed 2).
  const claimed = new Uint8Array(n);
  const faint = p => { const a = data[p * 4 + 3]; return a > 0 && a <= threshold && !label[p]; };
  const seeds = [[], []];
  for (let p = 0; p < n; p++) {
    if (!faint(p)) continue;
    let keep = false, gone = false;
    neighbors(p, q => { const l = label[q]; if (l) { if (areas[l] < floor) gone = true; else keep = true; } });
    if (keep) { claimed[p] = 1; seeds[0].push(p); } else if (gone) { claimed[p] = 2; seeds[1].push(p); }
  }
  const spread = (cur, take) => {
    for (let step = 1; step < reach && cur.length; step++) {
      const next = [];
      for (const p of cur) neighbors(p, q => { if (!claimed[q] && faint(q)) { claimed[q] = take; next.push(q); } });
      cur = next;
    }
  };
  spread(seeds[0], 1); spread(seeds[1], 2);
  let cleared = 0;
  for (let p = 0; p < n; p++) {
    const l = label[p];
    if ((l && areas[l] < floor) || (!l && (claimed[p] === 2 || (soft && !claimed[p] && data[p * 4 + 3] > thin)))) { if (data[p * 4 + 3]) { data[p * 4 + 3] = 0; cleared++; } }
  }
  return cleared;
}

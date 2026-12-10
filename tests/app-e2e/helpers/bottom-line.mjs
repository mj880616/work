// HOME-저장줄맞춤(2026-12-09): '입력칸 + 옆 단추' 한 줄에서 입력칸 아래 테두리와 단추 아래 끝이 같은 선인지 잰다.
// 배치 좌표(getBoundingClientRect)만 보면 같아도, 배율이 소수(폴드 2.625·PC 140%)일 때 그려진 화면점이 1점 어긋날 수 있어
// 두 가지를 함께 본다: ① 배치 좌표 아래 끝 차이(CSS px) ② 화면 사진에서 입력칸 아래 선과 단추 바탕이 칠해진 아래 끝(화면점, 흐린 줄은 칠해진 만큼).
import { expect } from '@playwright/test';

// 화면 사진(PNG)을 브라우저에서 풀어 세로 한 줄의 색을 읽는다(외부 꾸러미 없이).
async function columns(page, png, xs) {
  return page.evaluate(async ({ b64, xs }) => {
    const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
    const bmp = await createImageBitmap(new Blob([bin], { type: 'image/png' }));
    const cv = new OffscreenCanvas(bmp.width, bmp.height), cx = cv.getContext('2d');
    cx.drawImage(bmp, 0, 0);
    const data = cx.getImageData(0, 0, bmp.width, bmp.height).data;
    return xs.map(fx => {
      const x = Math.min(bmp.width - 1, Math.max(0, Math.round(fx * bmp.width)));
      const col = [];
      for (let y = 0; y < bmp.height; y++) { const i = (y * bmp.width + x) * 4; col.push([data[i], data[i + 1], data[i + 2]]); }
      return col;
    });
  }, { b64: png.toString('base64'), xs });
}
// 그 칸 아래 끝의 위치(화면점 단위, 소수): 바탕색(맨 아래 화면점)과 가장 다른 색(선·바탕의 진한 색)을 1로 보고,
// 진하게 다 칠해진 마지막 줄 다음부터 흐리게 칠해진 정도를 더한다(소수 배율의 반쯤 칠해진 줄까지 센다).
function inkEdge(col) {
  const bg = col[col.length - 1], dist = c => Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]);
  const peak = Math.max(...col.map(dist));
  if (!peak) return -1;
  const cover = col.map(c => Math.min(1, dist(c) / peak));
  let full = -1;
  cover.forEach((v, y) => { if (v >= 0.95) full = y; });
  let edge = full + 1;
  for (let y = full + 1; y < cover.length; y++) edge += cover[y];
  return edge;
}

// input·button: Locator. 둘이 같은 줄에 있다고 보고, 아래 끝 근처만 찍어 잰다.
export async function bottomLineGap(page, input, button) {
  const [a, b] = [await input.boundingBox(), await button.boundingBox()];
  const layout = Math.abs((a.y + a.height) - (b.y + b.height));
  const left = Math.min(a.x, b.x), right = Math.max(a.x + a.width, b.x + b.width);
  const bottom = Math.max(a.y + a.height, b.y + b.height);
  const clip = { x: left, y: bottom - 8, width: right - left, height: 12 };
  const png = await page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
  // 입력칸은 둥근 모서리를 피해 왼쪽에서 30%, 단추는 가운데(글자는 아래 끝 8px 안에 없다).
  const xa = (a.x + a.width * 0.3 - left) / clip.width, xb = (b.x + b.width / 2 - left) / clip.width;
  const [ca, cb] = await columns(page, png, [xa, xb]);
  return { layout, pixel: Math.abs(inkEdge(ca) - inkEdge(cb)) };
}

export async function expectSameBottomLine(page, input, button, label = '') {
  const gap = await bottomLineGap(page, input, button);
  expect(gap.layout, `${label} 배치 좌표 아래 끝 차이(CSS px)`).toBeLessThanOrEqual(0.5);
  expect(gap.pixel, `${label} 그려진 아래 끝 차이(화면점)`).toBeLessThanOrEqual(0.1);
}

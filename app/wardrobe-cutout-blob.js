import {cutoutRgba} from './wardrobe-cutout.mjs';
// 옷장 시트 그림(투명 PNG) blob에서 옷과 떨어진 작은 덩어리(별 표시)를 뺀 PNG blob을 돌려준다. 코디 화면도 이 함수로 옷 그림을 받는다.
// 바꿀 것이 없거나 풀 수 없으면 받은 blob 그대로 돌려준다(오류를 띄우지 않음).
export async function cutoutPicBlob(blob) {
  try {
    const bitmap = await createImageBitmap(blob);
    const {width, height} = bitmap, canvas = document.createElement('canvas');
    canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.drawImage(bitmap, 0, 0); bitmap.close?.();
    const image = ctx.getImageData(0, 0, width, height);
    if (!cutoutRgba(image.data, width, height)) return blob;
    ctx.putImageData(image, 0, 0);
    return await new Promise(done => canvas.toBlob(out => done(out || blob), 'image/png'));
  } catch { return blob; }
}

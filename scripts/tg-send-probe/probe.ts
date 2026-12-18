// TGSEND PR1 가능성 시험 — 그냥 Deno에서 한 경우씩 돈다(라이브러리끼리 섞이지 않게 경우마다 따로 실행).
//   deno run --no-prompt --allow-net --allow-read --allow-env --allow-sys --allow-write=<DENO_DIR> scripts/tg-send-probe/probe.ts gramjs-tcp
// 경우: gramjs-tcp · gramjs-wss · mtcute-tcp · mtcute-web. 결과는 JSON 한 줄(글·비밀값 없음).
import { probeGramjs, probeGramjsUpload, probeMtcute } from './libs.ts';

const which = Deno.args[0] ?? '';
let result;
if (which === 'gramjs-tcp' || which === 'gramjs-wss') {
  result = await probeGramjs(() => import('npm:telegram@2'), which === 'gramjs-wss' ? 'wss' : 'tcp');
} else if (/^upload-\d{1,3}$/.test(which)) {
  result = await probeGramjsUpload(() => import('npm:telegram@2.26.22'), Number(which.slice(7)));
} else if (which === 'mtcute-tcp') {
  result = await probeMtcute(() => import('jsr:@mtcute/deno@0.32.9'), () => import('jsr:@mtcute/core@0.32.9'), 'deno');
} else if (which === 'mtcute-web') {
  result = await probeMtcute(() => import('jsr:@mtcute/web@0.32.9'), () => import('jsr:@mtcute/core@0.32.9'), 'web');
} else {
  console.error('경우를 하나 고르세요: gramjs-tcp | gramjs-wss | mtcute-tcp | mtcute-web | upload-<MB>');
  Deno.exit(2);
}
console.log(JSON.stringify({ runtime: `deno ${Deno.version.deno}`, ...result }));
// 라이브러리가 남긴 타이머·소켓 때문에 멈추지 않게 바로 끝낸다.
Deno.exit(0);

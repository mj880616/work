// TGSEND PR1 가능성 시험 — Edge 런타임 사용자 작업자: mtcute(jsr:@mtcute/deno). 정적 import로 묶어 운영 배포와 같게 한다.
import * as mt from 'jsr:@mtcute/deno';
import * as core from 'jsr:@mtcute/core';
import { probeMtcute } from '../../libs.ts';

Deno.serve(async (_req: Request) => {
  const result = await probeMtcute(() => Promise.resolve(mt), () => Promise.resolve(core));
  return new Response(JSON.stringify({ runtime: 'supabase edge-runtime', ...result }), { headers: { 'content-type': 'application/json' } });
});

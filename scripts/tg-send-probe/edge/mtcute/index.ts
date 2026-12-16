// TGSEND PR1 가능성 시험 — Edge 런타임 사용자 작업자: mtcute web 판(jsr:@mtcute/web, 웹소켓).
// deno 판(jsr:@mtcute/deno)은 node:sqlite를 가져와 Edge 런타임에서 작업자가 뜨지 않는다(1차 시험 결과).
import * as mt from 'jsr:@mtcute/web@0.32.9';
import * as core from 'jsr:@mtcute/core@0.32.9';
import { probeMtcute } from '../../libs.ts';

Deno.serve(async (_req: Request) => {
  const result = await probeMtcute(() => Promise.resolve(mt), () => Promise.resolve(core), 'web');
  return new Response(JSON.stringify({ runtime: 'supabase edge-runtime', ...result }), { headers: { 'content-type': 'application/json' } });
});

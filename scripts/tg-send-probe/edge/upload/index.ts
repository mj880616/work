// TGSEND2-FILE PR6a 가능성 시험 — Edge 런타임 사용자 작업자: 첨부 올리기를 크기마다(운영과 같은 GramJS 판, 정적 import).
import * as gram from 'npm:telegram@2.26.22';
import { probeGramjsUpload } from '../../libs.ts';

Deno.serve(async (req: Request) => {
  const mb = Math.min(100, Math.max(1, Number(new URL(req.url).searchParams.get('mb')) || 1));
  const result = await probeGramjsUpload(() => Promise.resolve(gram), mb);
  return new Response(JSON.stringify({ runtime: 'supabase edge-runtime', ...result }), { headers: { 'content-type': 'application/json' } });
});

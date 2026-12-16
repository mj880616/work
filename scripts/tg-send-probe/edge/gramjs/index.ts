// TGSEND PR1 가능성 시험 — Edge 런타임 사용자 작업자: GramJS(npm:telegram). 정적 import로 묶어 운영 배포와 같게 한다.
import * as gram from 'npm:telegram@2';
import { probeGramjs } from '../../libs.ts';

Deno.serve(async (req: Request) => {
  const transport = new URL(req.url).searchParams.get('transport') === 'wss' ? 'wss' : 'tcp';
  const result = await probeGramjs(() => Promise.resolve(gram), transport);
  return new Response(JSON.stringify({ runtime: 'supabase edge-runtime', ...result }), { headers: { 'content-type': 'application/json' } });
});

// TGSEND PR1 가능성 시험 — Supabase Edge 런타임(docker supabase/edge-runtime) 안의 '주 서비스'.
// 요청마다 사용자 작업자(user worker)를 운영과 같은 제한(메모리 256 MB, CPU 소프트 1초·하드 2초, 벽시계 150초)으로
// 새로 만들어(차가운 시작) 시험 서비스를 부른다. 주소: /gramjs?transport=tcp|wss, /mtcute, /upload?mb=20(첨부 올리기 — CPU 하드 한도에 걸리면 worker_error)
// deno-lint-ignore-file no-explicit-any
declare const EdgeRuntime: any;

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  const name = url.pathname.split('/').filter(Boolean)[0];
  if (name !== 'gramjs' && name !== 'mtcute' && name !== 'upload') return new Response('not found', { status: 404 });
  const t0 = performance.now();
  try {
    const worker = await EdgeRuntime.userWorkers.create({
      servicePath: `/home/deno/probe/edge/${name}`,
      memoryLimitMb: 256,
      workerTimeoutMs: 150_000,
      noModuleCache: false,
      importMapPath: null,
      envVars: [],
      forceCreate: true,
      netAccessDisabled: false,
      cpuTimeSoftLimitMs: 1000,
      cpuTimeHardLimitMs: 2000,
    });
    const created = Math.round(performance.now() - t0);
    const res = await worker.fetch(req);
    const body = await res.text();
    return new Response(JSON.stringify({ worker_create_ms: created, total_ms: Math.round(performance.now() - t0), status: res.status, body: body.slice(0, 4000) }), {
      headers: { 'content-type': 'application/json' },
    });
  } catch (e) {
    const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e);
    return new Response(JSON.stringify({ total_ms: Math.round(performance.now() - t0), worker_error: msg.slice(0, 400) }), {
      status: 500,
      headers: { 'content-type': 'application/json' },
    });
  }
});

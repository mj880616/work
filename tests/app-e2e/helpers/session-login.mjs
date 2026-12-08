import {readFileSync} from 'node:fs';
// Test-only sign-in. The Web2 login screen has only the Google button, so tests start a
// session the way the Google return does: a session object is written through the runtime
// session store (here taken from the fixture's mocked token response), then the login
// page's own "already signed in" path returns to the requested screen.
export async function signInWithSession(page,email='qa@example.org'){
  await page.waitForFunction(()=>location.pathname.endsWith('/app/login/')&&!!window.KPTUAuth&&!!window.KPTURuntime&&!!document.querySelector('#googleLoginBtn'));
  await page.evaluate(async address=>{
    const {url,key}=window.KPTURuntime.config;
    const response=await fetch(url+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:key,'Content-Type':'application/json'},body:JSON.stringify({email:address,password:'fixture'}),cache:'no-store'});
    const data=await response.json();
    data.expires_at=data.expires_at||Math.floor(Date.now()/1000)+(data.expires_in||3600);
    window.KPTURuntime.session.write(data);
    const target=window.KPTUAuth.safeReturn(new URLSearchParams(location.search).get('return'));
    // 이동은 이 호출이 값을 돌려준 다음 틱에 한다 — 같은 호출 안에서 바로 이동하면 이동이 먼저 확정될 때
    // 'Execution context was destroyed'로 호출 자체가 실패한다(STAB-로그인이동경합, 시험이 겹쳐 돌 때 간헐).
    // 다음 틱은 setTimeout이 아니라 MessageChannel로 잡는다: 시계를 멈춘 시험(page.clock.install·pauseAt)은 setTimeout을 돌리지 않아 이동이 영영 안 일어난다.
    const tick=new MessageChannel();tick.port1.onmessage=()=>location.replace(target);tick.port2.postMessage(0);
  },email);
}

// 로그인한 채로 바로 화면 열기(OPS-CI속도 ③, V92-CI4). 위 signInWithSession과 같은 세션을 같은 방법으로 만든다 —
// 시험이 흉내 낸 토큰 응답(/auth/v1/token)을 페이지 안에서 받아, 앱이 읽는 세션 칸(runtime-client.js의 sessionKey)에 그대로 넣고,
// 요청한 화면으로 location.replace 한다. 다른 점은 로그인 화면(스크립트·글꼴·CSS를 다 불러오는 페이지)을 거치지 않고,
// 같은 출처의 빈 문서 한 장(시험 안에서만 돌려주는 가짜 주소, 서버에 가지 않음)에서 한다는 것뿐이다.
// 방문 기록도 같다: 빈 문서는 replace로 바뀌므로 [이전 페이지, 요청한 화면] 그대로다(뒤로가기 시험 영향 없음).
// 로그인 화면·익명 차단·로그인으로 보내기 자체를 보는 시험은 이 도우미를 쓰지 않고 loginEntry + signInWithSession을 그대로 쓴다.
const RUNTIME_SOURCE=readFileSync(new URL('../../../app/runtime-client.js',import.meta.url),'utf8');
const runtimeValue=name=>{
  const m=RUNTIME_SOURCE.match(new RegExp(`\\b${name}:'([^']+)'`));
  if(!m)throw new Error(`runtime-client.js에서 ${name}을 찾지 못함`);
  return m[1];
};
export const SIGNED_IN_RUNTIME=Object.freeze({url:runtimeValue('url'),key:runtimeValue('key'),sessionKey:runtimeValue('sessionKey')});
const RUNTIME=SIGNED_IN_RUNTIME;
// 로그인 화면·로그인 경계 자체를 보는 시험 파일: openSignedIn으로 바꾸지 않고 로그인 화면을 그대로 거친다(tests/ci-e2e-signed-in.test.mjs가 지킴).
export const LOGIN_SCREEN_SPECS=Object.freeze([
  'public-workspace-auth.spec.mjs', // 로그인 화면·작업공간 경계
  'nonmember-access.spec.mjs',      // 로그인 화면에 가입·초대 칸이 없음을 본다
  'workspace.spec.mjs',             // 로그인 버튼이 보인 뒤 로그인
  'workspace-start.spec.mjs',       // 처음 온 사람 로그인 → 작업공간 시작
  'save-bookmarklet.spec.mjs',      // 저장 주소 → 로그인 화면 → 되돌아가기
  'startup-performance.spec.mjs',   // 로그인 화면부터 첫 화면까지 시간을 잰다
  'mcp-read-settings.spec.mjs',     // 연결 동의 화면 로그인 흐름
]);
const START_PATH='/app/__e2e-signed-in-start__';
export async function openSignedIn(page,targetUrl,email='qa@example.org'){
  const target=new URL(targetUrl);
  // 로그인 화면의 safeReturn과 같은 조건: 앱 안 주소이고 로그인 화면이 아니어야 한다(시험 실수를 바로 알리기 위해 던진다).
  if(!target.pathname.startsWith('/app/')||target.pathname.startsWith('/app/login/'))throw new Error(`openSignedIn: 앱 화면 주소가 아님: ${target.href}`);
  const start=new URL(START_PATH,target.origin).href;
  const serve=route=>route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><title>e2e</title>'});
  await page.route(start,serve);
  try{
    await page.goto(start);
    await page.evaluate(async ({address,runtime,href})=>{
      const response=await fetch(runtime.url+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:runtime.key,'Content-Type':'application/json'},body:JSON.stringify({email:address,password:'fixture'}),cache:'no-store'});
      const data=await response.json();
      data.expires_at=data.expires_at||Math.floor(Date.now()/1000)+(data.expires_in||3600);
      localStorage.setItem(runtime.sessionKey,JSON.stringify(data));
      // 다음 틱 이동: signInWithSession과 같은 이유(실행 문맥 사라짐 경합·멈춘 시계).
      const tick=new MessageChannel();tick.port1.onmessage=()=>location.replace(href);tick.port2.postMessage(0);
    },{address:email,runtime:RUNTIME,href:target.href});
    await page.waitForURL(url=>url.origin===target.origin&&url.pathname===target.pathname,{waitUntil:'commit'});
  }finally{
    await page.unroute(start,serve);
  }
}

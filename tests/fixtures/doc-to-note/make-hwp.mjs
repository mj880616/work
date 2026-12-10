// NOTE-파일로노트 3단계 시험 문서: report.hwpx(같은 지어낸 글)를 앱에 들어 있는 rhwp(칸막이 편집기)로 열어 옛 한글(HWP) 바이너리로 내보낸다.
// 실행: 앱 정적 서버(python3 tests/app-e2e/helpers/static-server.py 8123)를 띄운 뒤 node tests/fixtures/doc-to-note/make-hwp.mjs
// 만든 report.hwp는 저장소에 함께 둔다(화면 시험이 읽는다).
import {createRequire} from 'node:module';
import {readFileSync, writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
const {chromium} = createRequire(import.meta.url)('playwright');
const DIR = dirname(fileURLToPath(import.meta.url));
const origin = process.env.APP_E2E_ORIGIN || 'http://127.0.0.1:8123';
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.goto(origin + '/app/release-notes/');
  const b64 = readFileSync(join(DIR, 'report.hwpx')).toString('base64');
  const out = await page.evaluate(async b64 => {
    const {createSandboxedEditor} = await import('/app/hwp-frame.js');
    const host = document.createElement('div'); host.style.cssText = 'width:800px;height:600px'; document.body.append(host);
    const ed = await createSandboxedEditor(host);
    await ed.loadFile(Uint8Array.from(atob(b64), c => c.charCodeAt(0)), 'report.hwpx', {skipUnsavedGuard:true});
    const bytes = await ed.exportHwp();
    let s = ''; for (const b of bytes) s += String.fromCharCode(b);
    return {b64:btoa(s), pages:await ed.pageCount()};
  }, b64);
  writeFileSync(join(DIR, 'report.hwp'), Buffer.from(out.b64, 'base64'));
  console.log(`만듦: report.hwp (${out.pages}쪽)`);
} finally { await browser.close(); }

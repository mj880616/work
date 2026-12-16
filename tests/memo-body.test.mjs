import test from 'node:test';
import assert from 'node:assert/strict';
import {memoBlocks, memoBodyHtml, memoInlineHtml, memoPreview} from '../app/memo-body.mjs';
// 요청 #4324: 메모 글 서식 — 줄바꿈·빈 줄·목록·굵게는 살리고, 글 속 태그는 글자로만 보인다.
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const BODY = '결론부터\n\n- 가\n- 나 **굵게**\n\n1. 하나\n2. 둘\r\n끝 줄';

test('덩어리: 문단·글머리 목록·번호 목록, 빈 줄이 가른다', () => {
  assert.deepEqual(memoBlocks(BODY), [{t: 'p', lines: ['결론부터']}, {t: 'ul', items: ['가', '나 **굵게**']}, {t: 'ol', items: ['하나', '둘']}, {t: 'p', lines: ['끝 줄']}]);
  assert.deepEqual(memoBlocks('한 줄\n둘째 줄'), [{t: 'p', lines: ['한 줄', '둘째 줄']}]);
  assert.deepEqual(memoBlocks('  \n'), []);
});
test('HTML: 줄바꿈은 <br>, 목록은 ul·ol, **굵게**는 strong, 꼬리는 마지막 덩어리 끝', () => {
  const html = memoBodyHtml(BODY, esc, {tail: '<i>T</i>'});
  assert.match(html, /<ul class="mb"><li><span class="memo-th-body">가<\/span><\/li><li><span class="memo-th-body">나 <strong>굵게<\/strong><\/span><\/li><\/ul>/);
  assert.match(html, /<ol class="mb">/);
  assert.match(html, /<p class="mb"><span class="memo-th-body">끝 줄<\/span><i>T<\/i><\/p>$/);
  assert.match(memoBodyHtml('가\n나', esc), /가<br>나/);
});
test('안전: 글 속 태그·속성·스크립트 주소는 글자로만, http 주소만 링크', () => {
  const html = memoBodyHtml('<script>x()</script> **<img src=x onerror=1>**\njavascript:alert(1) https://a.example.com/x', esc);
  assert.ok(!/<script|<img/.test(html));
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /<a class="memo-th-link" href="https:\/\/a\.example\.com\/x"/);
  assert.ok(!/href="javascript/.test(html));
  assert.ok(!/<a /.test(memoInlineHtml('https://a.example.com/x', esc))); // 누르는 줄 안은 링크 없이 글자만
  assert.equal(memoInlineHtml('가\n\n\n\n나', esc), '가<br><br>나');
});
test('미리보기: 첫 줄만(목록·굵게 표시는 걷음), 더 있으면 …', () => {
  assert.equal(memoPreview('한 줄뿐'), '한 줄뿐');
  assert.equal(memoPreview('\n\n- **첫** 줄\n둘째'), '첫 줄 …');
  assert.equal(memoPreview(BODY), '결론부터 …');
  assert.equal(memoPreview(''), '');
});

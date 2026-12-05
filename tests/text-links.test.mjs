import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {linkParts, linkifyHtml, safeHttpUrl} from '../app/text-links.mjs';

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const links = t => linkParts(t).filter(p => p.url).map(p => p.url);

test('https 주소는 링크, 이어 붙이면 원문과 같다', () => {
  const t = '이 영상 보세요 https://www.youtube.com/watch?v=abc123&t=5 끝';
  assert.deepEqual(links(t), ['https://www.youtube.com/watch?v=abc123&t=5']);
  assert.equal(linkParts(t).map(p => p.text).join(''), t);
});

test('끝의 문장부호·짝 없는 괄호는 주소에서 뺀다', () => {
  assert.deepEqual(links('https://a.com/x.'), ['https://a.com/x']);
  assert.deepEqual(links('보기: https://a.com/x, 그리고'), ['https://a.com/x']);
  assert.deepEqual(links('(https://a.com/x)'), ['https://a.com/x']);
  assert.deepEqual(links('[https://a.com/x]'), ['https://a.com/x']);
  assert.deepEqual(links('"https://a.com/x"'), ['https://a.com/x']);
  assert.deepEqual(links('https://a.com/x?!'), ['https://a.com/x']);
  assert.deepEqual(links('https://en.wikipedia.org/wiki/A_(b)'), ['https://en.wikipedia.org/wiki/A_(b)']);
  const parts = linkParts('https://a.com/x).');
  assert.deepEqual(parts, [{text: 'https://a.com/x', url: 'https://a.com/x'}, {text: ').'}]);
});

test('http·https만 링크: javascript·data·mailto·ftp는 글자 그대로', () => {
  for (const t of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'mailto:a@b.com', 'ftp://a.com/x', 'JaVaScRiPt:alert(1)', 'https://', 'http:// x']) assert.deepEqual(links(t), [], t);
  assert.equal(safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(safeHttpUrl('https://a.com'), 'https://a.com/');
});

test('HTML 글자는 실행되지 않게 막힌다(<script>·<img onerror>)', () => {
  const html = linkifyHtml('<script>alert(1)</script><img src=x onerror=alert(1)> https://a.com/x?a=1&b="2"', esc, 'memo-th-link');
  assert.ok(!html.includes('<script'));
  assert.ok(!html.includes('<img'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.equal((html.match(/<a /g) || []).length, 1);
  assert.match(html, /<a class="memo-th-link" href="https:\/\/a\.com\/x\?a=1&amp;b=" target="_blank" rel="noopener noreferrer">/);
});

test('여러 주소·줄바꿈·한글 사이', () => {
  assert.deepEqual(links('https://a.com\nhttps://b.com/가'), ['https://a.com/', 'https://b.com/가'].map((x, i) => i ? x : 'https://a.com'));
});

test('같은 종류 곳이 모두 공용 부품을 쓴다(메모 칸·옛 노트 메모 한 줄)', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  assert.match(read('app/memo-thread.js'), /linkifyHtml\(m\.body, esc/);
  assert.match(read('app/now-detail.js'), /linkifyHtml\(cur\.memo\.raw_text, esc/);
});

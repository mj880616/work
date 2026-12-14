// EDMARK111(요청 #4433): 번호·글머리 목록 줄과 Shift+Enter 뒤 줄에도 형광펜·글자색·굵게 등 서식이 먹는다. 합성 데이터만.
import {test, expect} from '@playwright/test';
import {appOrigin} from './helpers/test-origin.mjs';

const url = `${appOrigin}/tests/app-e2e/ed-editor-fixture.html`;
const t = (text, marks) => ({type: 'text', text, ...(marks ? {marks} : {})});
const p = (...c) => ({type: 'paragraph', attrs: {style: 'body2'}, content: c});
const li = (...c) => ({type: 'list_item', content: [p(...c)]});
const doc = (...c) => ({v: 'ed1', doc: {type: 'doc', content: c}});
const D = doc(
  {type: 'heading', attrs: {level: 2}, content: [t('자기 점검 질문')]},
  {type: 'ordered_list', content: [li(t('첫째')), li(t('둘째')), li(t('셋째'))]},
  p(t('앞줄'), {type: 'hard_break'}, t('뒷줄'), {type: 'hard_break'}, t('끝줄')),
);
const open = async page => {
  await page.goto(`${url}?doc=${encodeURIComponent(JSON.stringify(D))}`);
  await expect(page.locator('body')).toHaveAttribute('data-ready', '1');
};
// 문서 전체를 고른다(제목 시작~끝줄 끝).
const selectAll = page => page.evaluate(() => { const {view} = window.ed; const pmSel = view.state.selection.constructor; view.dispatch(view.state.tr.setSelection(pmSel.create(view.state.doc, 1, view.state.doc.content.size - 1))); view.focus(); });
const dump = page => page.evaluate(() => { const out = []; window.ed.view.state.doc.descendants(n => { if (n.isText || n.type.name === 'hard_break') out.push([n.isText ? n.text : '<br>', n.marks.map(m => m.type.name + (m.attrs.color ? ':' + m.attrs.color : ''))]); }); return out; });

test.describe('PC 1280', () => {
  test.use({viewport: {width: 1280, height: 800}});
  for (const [name, mark, pick] of [['형광펜', 'highlight', '형광펜 분홍'], ['글자색', 'color', '글자색 파랑']]) {
    test(`${name}: 번호 목록 줄·Shift+Enter 줄·여러 줄 걸친 고르기 모두 먹는다`, async ({page}) => {
      await open(page);
      await selectAll(page);
      const pop = page.getByRole('toolbar', {name: '글자 서식'});
      await expect(pop).toBeVisible();
      await pop.getByRole('button', {name, exact: true}).click();
      await pop.getByRole('button', {name: pick}).click();
      const got = await dump(page);
      const texts = got.filter(([x]) => x !== '<br>');
      expect(texts.map(([x]) => x)).toEqual(['자기 점검 질문', '첫째', '둘째', '셋째', '앞줄', '뒷줄', '끝줄']);
      for (const [x, m] of got) expect(m.some(s => s.startsWith(mark + ':')), `${x} → ${m}`).toBe(true);
      // 눈에 보이는 DOM도 같다
      const cls = mark === 'highlight' ? 'mark.ed-hl' : 'span.ed-c';
      for (const x of ['첫째', '둘째', '셋째', '앞줄', '뒷줄', '끝줄']) await expect(page.locator(`.ed-input ${cls}`, {hasText: x}).first()).toBeVisible();
    });
  }
});

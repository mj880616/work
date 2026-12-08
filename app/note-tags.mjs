// V90-TG1 노트 태그(이슈 #3777, 2026-12-08 사용자 결정): 노트 태그의 원본은 노트 표의 태그 칸(app_notes.tags, migration 20261208210000) 하나다.
// 본문·제목의 #글자는 그냥 글자이고 태그로 읽지 않는다. 태그는 노트 화면의 태그 칸([+ 태그]·칩 이름 수정·칩 ×)에서만 더하고 고치고 뺀다.
// 이 파일은 화면 없이 도는 계산만 한다(Node 시험이 돈다). 저장은 basket-notes.js의 노트 저장 길(basket-data.js) 하나다.
// 낱말 규칙: 앞의 # 없이, 글자·숫자·_·-(1~40자, 글자가 하나는 있어야 함, -로 시작하지 않음, 끝의 -·_는 뗌). 같은 태그는 대소문자를 가리지 않고 하나.
// 서버 검사(app_notes_tags_check: 50개·1~40자·허용 글자)는 이보다 넓은 안전망이다.
export const TAG_MAX = 40;
export const TAG_LIMIT = 50;
export const TAG_INPUT_HELP = '태그는 글자를 하나 넣어 40자까지 써 주세요(기호는 _ - 만).';
export const TAG_LIMIT_HELP = `태그는 노트 하나에 ${TAG_LIMIT}개까지 붙일 수 있어요.`;
const WORD = /^[\p{L}\p{N}_][\p{L}\p{N}_-]*$/u;
const LETTER = /\p{L}/u;
export const tagKey = tag => String(tag || '').toLocaleLowerCase('ko');

// 입력 글 → 태그 낱말(앞의 # 떼고, 띄어쓰기는 _로, 끝 -·_ 뗌). 태그가 될 수 없으면 null.
export function cleanTagInput(input) {
  const s = String(input ?? '').trim().replace(/^#+/, '').trim().replace(/\s+/g, '_').replace(/[-_]+$/, '');
  if (!s || [...s].length > TAG_MAX || !WORD.test(s) || !LETTER.test(s)) return null;
  return s;
}

// 저장된 칸 값 → 화면이 쓰는 태그 목록(글자만, 같은 태그는 처음 것 하나). 칸이 없거나 배열이 아니면 빈 목록.
export function normalTags(list) {
  const seen = new Map();
  for (const item of Array.isArray(list) ? list : []) {
    if (typeof item !== 'string' || !item) continue;
    const key = tagKey(item);
    if (!seen.has(key)) seen.set(key, item);
  }
  return [...seen.values()];
}
export const tagsOfNote = note => normalTags(note?.tags);

// 두 목록이 같은가(차례까지). 고치기 화면의 '바뀐 것 있음' 판단.
export const sameTags = (a, b) => { const x = normalTags(a), y = normalTags(b); return x.length === y.length && x.every((t, i) => t === y[i]); };

// 더하기: {ok, tags} 또는 {ok:false, message}. 이미 있는 태그(대소문자 무시)면 바뀌지 않고 ok(already).
export function addTag(list, input) {
  const tags = normalTags(list), word = cleanTagInput(input);
  if (!word) return {ok: false, message: TAG_INPUT_HELP};
  if (tags.some(t => tagKey(t) === tagKey(word))) return {ok: true, tags, already: true};
  if (tags.length >= TAG_LIMIT) return {ok: false, message: TAG_LIMIT_HELP};
  return {ok: true, tags: [...tags, word]};
}
// 빼기: key(대소문자 무시) 태그를 뺀 목록.
export const removeTag = (list, key) => normalTags(list).filter(t => tagKey(t) !== tagKey(key));
// 이름 바꾸기: key 태그를 input으로(자리 그대로). 바꾼 이름이 다른 태그와 같으면(대소문자 무시) 하나로 합친다(앞 자리 하나).
export function renameTag(list, key, input) {
  const tags = normalTags(list), word = cleanTagInput(input);
  if (!word) return {ok: false, message: TAG_INPUT_HELP};
  const at = tags.findIndex(t => tagKey(t) === tagKey(key));
  if (at < 0) return {ok: false, message: '바꿀 태그를 찾지 못했어요.'};
  const next = tags.map((t, i) => (i === at ? word : t));
  return {ok: true, tags: normalTags(next)};
}

// 태그별 노트 수: 많은 순, 같으면 이름 차례. [{tag, key, count}]
export function tagGroups(notes) {
  const groups = new Map();
  for (const note of notes || []) for (const tag of tagsOfNote(note)) {
    const key = tagKey(tag), g = groups.get(key);
    if (g) g.count += 1; else groups.set(key, {tag, key, count: 1});
  }
  return [...groups.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, 'ko'));
}

export const noteHasTag = (note, key) => tagsOfNote(note).some(tag => tagKey(tag) === key);

// V90-BR1 사업 보고 서식 저장: 결과 원문·특이사항 칸은 노트와 같은 편집기이고, 원래 글 상자(#meetingTranscript 등)는 창 안에 숨은
// '글자 면'으로 남는다(app/record-text-write.js). 편집기 동작이 시험 대상이 아닌 시험(저장 본문·연결·종류 등)은 글자를 그대로 넣는다:
// 화면 코드가 쓰는 길(.value)과 같은 길로 넣고 input을 알린다 — 편집기에도 같은 글이 열리고, 저장되는 글자는 넣은 그대로다.
// 편집기에서 직접 치고 고르는 동작은 tests/app-e2e/meeting-doc-field.spec.mjs가 본다.
export async function fillRecordText(box, text) {
  await box.waitFor({state: 'attached'});
  await box.evaluate((el, value) => { el.value = value; el.dispatchEvent(new Event('input', {bubbles: true})); }, String(text));
}

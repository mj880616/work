import test from "node:test";
import assert from "node:assert/strict";
import { eventStartIso, milestoneCopyPatch, liveMilestones } from "../app/event-milestone-model.mjs";
import { milestoneChips } from "../app/home-read-model.js";
// CAL-일정사본맞추기(S86-06): 사업영역 주요 일정 행은 구글 일정의 사본 — 가짜 자료만 쓴다.
const now = Date.parse("2026-12-06T01:00:00Z"); // 한국 12월 6일 10:00
const project = [{ id: "p", status: "active" }];
const row = (id, start_at, extra = {}) => ({ id, project_id: "p", title: "일정 A", status: "planned", start_at, google_calendar_id: "c", google_event_id: "e-" + id, ...extra });
const event = (id, start, extra = {}) => ({ id: "e-" + id, calendarId: "c", title: "일정 A", start, end: start, ...extra });

test("일정 시작: 종일은 한국 0시, 시각 있는 일정은 그 순간, 못 읽으면 null", () => {
  assert.equal(eventStartIso({ allDay: true, start: "2026-12-03" }), "2026-12-02T15:00:00.000Z");
  assert.equal(eventStartIso({ start: "2026-12-03T14:00:00+09:00" }), "2026-12-03T05:00:00.000Z");
  assert.equal(eventStartIso({ start: "" }), null);
});
test("사본 맞추기: 다른 칸만 돌려주고, 같거나 다른 일정이면 빈 값", () => {
  const r = row("1", "2026-12-09T05:00:00.000Z", { title: "일정 A (옛)" });
  assert.deepEqual(milestoneCopyPatch(r, event("1", "2026-12-03T14:00:00+09:00")), { title: "일정 A", start_at: "2026-12-03T05:00:00.000Z" });
  assert.deepEqual(milestoneCopyPatch(row("1", "2026-12-03T05:00:00.000Z"), event("1", "2026-12-03T14:00:00+09:00")), {});
  assert.deepEqual(milestoneCopyPatch(r, event("2", "2026-12-03T14:00:00+09:00")), {});
  assert.deepEqual(milestoneCopyPatch(r, event("1", "", { title: "" })), {}, "읽을 수 없는 일정은 사본을 건드리지 않는다");
});
test("옛 날짜(12/9)로 남은 사본이 일정은 12/3으로 옮겨졌으면 다가오는 일에 없다(지난 일 D-3 버그)", () => {
  const stale = row("1", "2026-12-09T05:00:00.000Z");
  const before = milestoneChips(project, [stale], now);
  assert.equal(before[0].days, 3, "고치기 전: 사본만 보면 D-3");
  const { rows, patches } = liveMilestones([stale], new Map([["e-1", event("1", "2026-12-03T14:00:00+09:00")]]));
  assert.deepEqual(milestoneChips(project, rows, now), []);
  assert.deepEqual(patches, [{ id: "1", patch: { start_at: "2026-12-03T05:00:00.000Z" } }]);
});
test("제목을 고친 일정은 칩에 새 제목, 사본에 저절로 고칠 것으로 나온다", () => {
  const { rows, patches } = liveMilestones([row("1", "2026-12-08T05:00:00.000Z", { title: "일정 A (옛)" })], new Map([["e-1", event("1", "2026-12-08T14:00:00+09:00")]]));
  const chips = milestoneChips(project, rows, now);
  assert.equal(chips[0].title, "일정 A");
  assert.equal(chips[0].days, 2);
  assert.deepEqual(patches, [{ id: "1", patch: { title: "일정 A" } }]);
});
test("지운·취소한 일정의 사본은 빠지고, 못 읽은 일정·일정 없는 행은 그대로", () => {
  const rows = [row("1", "2026-12-07T05:00:00.000Z"), row("2", "2026-12-07T05:00:00.000Z"), row("3", "2026-12-07T05:00:00.000Z"), row("4", "2026-12-07T05:00:00.000Z", { google_event_id: null })];
  const out = liveMilestones(rows, new Map([["e-2", event("2", "2026-12-07T14:00:00+09:00", { status: "cancelled" })]]), new Set(["e-1"]));
  assert.deepEqual(out.rows.map((r) => r.id), ["3", "4"]);
});
test("D-숫자 경계: 어제는 없음, 오늘 D-day, 내일 D-1, 모레 D-2, 한국 자정 직전·직후", () => {
  const rows = [row("y", "2026-12-04T15:00:00.000Z"), row("t", "2026-12-05T15:00:00.000Z"), row("n", "2026-12-06T15:00:00.000Z"), row("m", "2026-12-07T15:00:00.000Z")];
  // 어제(12/5) 한국 0시 = 12/4 15:00Z, 오늘 = 12/5 15:00Z ...
  const chips = milestoneChips(project, rows, now);
  assert.deepEqual(chips.map((c) => [c.id, c.days]), [["t", 0], ["n", 1], ["m", 2]]);
  assert.equal(milestoneChips(project, rows, Date.parse("2026-12-06T14:59:00Z")).find((c) => c.id === "t").days, 0, "자정 직전은 아직 오늘");
  assert.equal(milestoneChips(project, rows, Date.parse("2026-12-06T15:01:00Z")).find((c) => c.id === "n").days, 0, "자정 직후는 다음 날이 오늘");
  assert.equal(milestoneChips(project, rows, Date.parse("2026-12-06T15:01:00Z")).some((c) => c.id === "t"), false, "자정 지나면 어제 것은 빠진다");
});

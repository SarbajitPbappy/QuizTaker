import { test } from "node:test";
import assert from "node:assert/strict";
import { isValidEmail, isUniversityEmail } from "../lib/email.ts";
import { hashPassword, verifyPassword, passwordProblem } from "../lib/password.ts";
import { describeEvent, violationList, autoDqReason, manualDqReason } from "../lib/dq.ts";
import { extractJson, normalizeMarks } from "../lib/ai.ts";
import { cameraErrorMessage } from "../lib/camera.ts";
import { deadlineOf, windowState, scheduleProblem, formatWhen } from "../lib/schedule.ts";

test("student emails: university or personal, but always exactly one plain address", () => {
  for (const ok of ["a@diu.edu.bd", "A.B@S.DIU.EDU.BD", "someone@gmail.com", "first.last+quiz@yahoo.co.uk"]) assert.equal(isValidEmail(ok), true, ok);
  for (const bad of ["plain", "@gmail.com", "a@localhost", "a b@gmail.com", "a@gmail.com,b@gmail.com", "a@gmail.com;b@x.com", "Name <a@gmail.com>", "a@gmail.com\nBcc: x@y.com"]) assert.equal(isValidEmail(bad), false, bad);
  for (const uni of ["a@diu.edu.bd", "x15-1234@s.diu.edu.bd"]) assert.equal(isUniversityEmail(uni), true, uni);
  for (const other of ["a@gmail.com", "a@evildiu.edu.bd", "a@diu.edu.bd.evil.com"]) assert.equal(isUniversityEmail(other), false, other);
});

test("passwords hash, verify and follow the policy", () => {
  const h = hashPassword("Correct-Horse-9");
  assert.ok(h.startsWith("scrypt$"));
  assert.equal(verifyPassword("Correct-Horse-9", h), true);
  assert.equal(verifyPassword("wrong-password-9", h), false);
  assert.notEqual(hashPassword("same-pass-12"), hashPassword("same-pass-12"), "salted");
  assert.equal(verifyPassword("x", "garbage"), false);
  assert.ok(passwordProblem("short1"));
  assert.ok(passwordProblem("onlyletterslong"));
  assert.equal(passwordProblem("longenough123"), null);
});

test("disqualification reasons are readable and ordered", () => {
  const ev = [
    { type: "fullscreen_exit", createdAt: "2026-12-06T10:05:00Z", strike: true },
    { type: "tab_hidden", createdAt: "2026-12-06T10:01:00Z", strike: true },
    { type: "mouse_left", createdAt: "2026-12-06T10:02:00Z", strike: false },
  ];
  const list = violationList(ev);
  assert.equal(list.length, 2, "only counted violations");
  assert.equal(list[0].text, "Switched to another browser tab", "oldest first");
  const reason = autoDqReason(2, ev);
  assert.match(reason, /limit of 2 violations/);
  assert.match(reason, /Last violation: Exited full-screen mode/);
  assert.match(autoDqReason(1, []), /limit of 1 violation\./);
  assert.equal(manualDqReason("t@diu.edu.bd", "copied answers"), "Disqualified by t@diu.edu.bd: copied answers");
  assert.equal(manualDqReason("t@diu.edu.bd"), "Disqualified by t@diu.edu.bd.");
  assert.equal(describeEvent("screenshot_shortcut", "Cmd/Win+Shift+4"), "Pressed a screenshot shortcut (Cmd/Win+Shift+4)");
  assert.equal(describeEvent("something_new"), "something new");
});

test("AI JSON extraction tolerates fences and chatter", () => {
  assert.deepEqual(extractJson('{"a":1}'), { a: 1 });
  assert.deepEqual(extractJson('Sure!\n```json\n{"a":[1,2]}\n```\nDone'), { a: [1, 2] });
  assert.throws(() => extractJson("no json here"));
});

test("question marks are normalised to the total", () => {
  const q = (marks: number) => ({ id: "q" + marks, type: "short" as const, text: "question text", marks, answerKey: "a", rubric: "r" });
  assert.equal(normalizeMarks([q(5), q(5)], 10)?.length, 2, "exact");
  const fixed = normalizeMarks([q(3.2), q(3.2), q(3.2)], 10)!;
  assert.ok(Math.abs(fixed.reduce((a, x) => a + x.marks, 0) - 10) < 1e-6, "small drift is rescaled");
  assert.equal(normalizeMarks([q(2), q(2)], 10), null, "big mismatch rejected");
});

test("camera errors explain the fix", () => {
  assert.match(cameraErrorMessage({ name: "NotAllowedError" }), /BLOCKED/);
  assert.match(cameraErrorMessage({}, "denied"), /BLOCKED/);
  assert.match(cameraErrorMessage({ name: "NotFoundError" }), /No camera/);
  assert.match(cameraErrorMessage({ name: "NotReadableError" }), /another app/);
  assert.match(cameraErrorMessage({ name: "NoCameraApi" }), /Chrome or Safari/);
});

test("exam schedule: window state, deadline and validation", () => {
  const t = (h: number) => new Date(Date.UTC(2027, 0, 1, h));
  const e = { opensAt: t(10), closesAt: t(12) };
  assert.equal(windowState(e, t(9).getTime()), "upcoming");
  assert.equal(windowState(e, t(10).getTime()), "open");
  assert.equal(windowState(e, t(12).getTime()), "ended");
  assert.equal(windowState({ opensAt: null, closesAt: null }), "open");
  assert.equal(deadlineOf(t(10), 30, t(12)), t(10).getTime() + 30 * 60_000);
  assert.equal(deadlineOf(t(11), 120, t(12)), t(12).getTime(), "a late start still ends at closing time");
  assert.equal(deadlineOf(t(11), 120, null), t(13).getTime());
  assert.equal(scheduleProblem(t(10), t(12), true, t(9).getTime()), null);
  assert.match(scheduleProblem(t(12), t(10), true, t(9).getTime())!, /after the opening/);
  assert.match(scheduleProblem(null, t(10), true, t(11).getTime())!, /past/);
  assert.equal(scheduleProblem(null, t(10), false, t(11).getTime()), null, "an unchanged past closing time does not block other edits");
  assert.match(formatWhen(t(4), "Asia/Dhaka"), /1 Jan 2027.*10:00/);
});

/**
 * End-to-end access-control test. Needs a running server and its database:
 *   E2E_BASE=http://localhost:3100  DATABASE_URL=postgresql://...  ADMIN_EMAIL=...  ADMIN_PASSWORD=...  node tests/e2e/isolation.cjs
 * Creates its own teachers and students (unique per run), so it can be repeated against any database.
 */
const { execSync } = require("node:child_process");
const BASE = process.env.E2E_BASE || "http://localhost:3100";
const SUPER = { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD };
if (!SUPER.email || !SUPER.password || !process.env.DATABASE_URL) { console.error("Set ADMIN_EMAIL, ADMIN_PASSWORD and DATABASE_URL"); process.exit(2); }

const sql = (q) => execSync(`psql "${process.env.DATABASE_URL}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
class Client {
  jar = {};
  async req(path, { method, json, form } = {}) {
    const headers = { cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; ") };
    if (json) headers["content-type"] = "application/json";
    const r = await fetch(BASE + path, { method: method ?? (json || form ? "POST" : "GET"), headers, body: form ?? (json ? JSON.stringify(json) : undefined) });
    for (const c of r.headers.getSetCookie?.() ?? []) {
      const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1);
      if (/Max-Age=0/i.test(c) || v === "") delete this.jar[k]; else this.jar[k] = v;
    }
    const body = (r.headers.get("content-type") ?? "").includes("json") ? await r.json() : {};
    return { status: r.status, ...body };
  }
}
const results = [];
const ok = (name, cond, extra = "") => { results.push(!!cond); console.log(cond ? "PASS" : "FAIL", name, cond ? "" : extra); };
const run = Date.now().toString(36);
const csv = (rows) => new File([["id,name,email", ...rows].join("\n")], "class.csv", { type: "text/csv" });
const upload = (c, rows) => { const f = new FormData(); f.set("file", csv(rows)); return c.req("/api/admin/students/upload", { form: f }); };
const ids = (r) => r.students.map((s) => s.studentId.replace(`-${run}`, "")).sort().join(",");
const newExam = (c, title) => {
  const f = new FormData(); f.set("title", title); f.set("pastedText", "Operating systems manage hardware. ".repeat(10));
  f.set("pattern", "5 MCQ x 2 marks ok"); f.set("criteria", "be fair please"); f.set("durationMin", "30"); f.set("totalMarks", "10");
  return c.req("/api/admin/exams", { form: f });
};

(async () => {
  const sa = new Client(), t1 = new Client(), t2 = new Client();
  ok("super admin logs in", (await sa.req("/api/admin/login", { json: SUPER })).ok);
  const mail = (n) => `t${n}-${run}@diu.edu.bd`;
  // The invitation code is emailed; with no SMTP configured the server prints the email, which is where the test reads it.
  const LOG = process.env.E2E_SERVER_LOG;
  const codeFor = (email) => {
    const text = require("node:fs").readFileSync(LOG, "utf8"); const i = text.lastIndexOf(`to=${email}`);
    return i < 0 ? null : (text.slice(i).match(/code: ([A-Z2-9]{5}-[A-Z2-9]{5})/) || [])[1] ?? null;
  };
  if (!LOG) { console.error("Set E2E_SERVER_LOG to the file the server's output is written to"); process.exit(2); }
  for (const [c, n] of [[t1, 1], [t2, 2]]) {
    const inv = await sa.req("/api/admin/admins", { json: { email: mail(n), name: `Teacher ${n}` } });
    ok(`teacher ${n} is invited by email (no password is ever shown to the super admin)`, inv.ok && inv.emailed && inv.tempPassword === undefined);
    const code = codeFor(mail(n));
    ok(`teacher ${n}'s invitation email carries a one-time code`, !!code);
    if (n === 1) {
      ok("an invited teacher cannot log in before accepting", (await new Client().req("/api/admin/login", { json: { email: mail(1), password: "Anything-123456" } })).status === 401);
      const wrong = new Client();
      for (let i = 0; i < 5; i++) await wrong.req("/api/admin/accept", { json: { email: mail(1), code: "AAAAA-AAAAA", password: "Teacher-1-Pass-2026" } });
      ok("a wrong code is refused", !(await wrong.req("/api/admin/accept", { json: { email: mail(1), code: "AAAAA-AAAAA", password: "Teacher-1-Pass-2026" } })).ok);
      ok("after 5 wrong guesses even the RIGHT code is dead (a new one must be requested)", !(await wrong.req("/api/admin/accept", { json: { email: mail(1), code: code, password: "Teacher-1-Pass-2026" } })).ok);
      const again = await sa.req(`/api/admin/admins/${sql(`select id from "Admin" where email='${mail(1)}'`)}`, { method: "PATCH", json: { sendCode: true } });
      ok("super admin resends the invitation", again.ok && again.emailed);
      const fresh = codeFor(mail(1)); ok("the resent email has a different code", !!fresh && fresh !== code);
      const weak = await c.req("/api/admin/accept", { json: { email: mail(1), code: fresh, password: "short1" } }); ok("a weak password is refused", !weak.ok, weak.error);
      const good = await c.req("/api/admin/accept", { json: { email: mail(1), code: fresh.toLowerCase().replace("-", " "), password: `Teacher-1-Pass-2026` } });
      ok("the right code (typed in any case) lets them choose a password and log in", good.ok && good.admin.role === "teacher");
      ok("the code works only once", !(await new Client().req("/api/admin/accept", { json: { email: mail(1), code: fresh, password: "Another-Pass-2026" } })).ok);
    } else {
      const acc = await c.req("/api/admin/accept", { json: { email: mail(n), code, password: `Teacher-${n}-Pass-2026` } });
      ok(`teacher ${n} accepts the invitation and is logged in`, acc.ok);
    }
  }
  ok("expired codes are refused", await (async () => {
    await sa.req("/api/admin/admins", { json: { email: `exp-${run}@diu.edu.bd`, name: "Expired" } });
    const c2 = codeFor(`exp-${run}@diu.edu.bd`); sql(`update "AdminToken" set "expiresAt" = now() - interval '1 hour' where "adminId" = (select id from "Admin" where email='exp-${run}@diu.edu.bd')`);
    return !(await new Client().req("/api/admin/accept", { json: { email: `exp-${run}@diu.edu.bd`, code: c2, password: "Expired-Pass-2026" } })).ok;
  })());
  // forgot password: same answer for unknown emails; the old password keeps working until the code is used
  const f1 = await new Client().req("/api/admin/forgot", { json: { email: `nobody-${run}@diu.edu.bd` } }), f2 = await new Client().req("/api/admin/forgot", { json: { email: mail(2) } });
  ok("forgot-password answers identically for unknown and known emails", f1.ok && f2.ok && f1.message === f2.message);
  await new Promise((r) => setTimeout(r, 1500));
  ok("requesting a reset does NOT lock the real owner out", (await new Client().req("/api/admin/login", { json: { email: mail(2), password: "Teacher-2-Pass-2026" } })).ok);
  const rc = codeFor(mail(2)), t2b = new Client();
  ok("the reset email carries a code", !!rc);
  ok("the code resets the password and the OLD password stops working", (await t2b.req("/api/admin/accept", { json: { email: mail(2), code: rc, password: "Teacher-2-New-Pass-2027" } })).ok && (await new Client().req("/api/admin/login", { json: { email: mail(2), password: "Teacher-2-Pass-2026" } })).status === 401);
  ok("...and the new password works", (await t2.req("/api/admin/login", { json: { email: mail(2), password: "Teacher-2-New-Pass-2027" } })).ok);
  // --- role limits
  ok("teacher cannot read settings", (await t1.req("/api/admin/settings")).status === 403);
  ok("teacher cannot list admins", (await t1.req("/api/admin/admins")).status === 403);
  ok("teacher cannot read the audit log", (await t1.req("/api/admin/audit")).status === 403);
  ok("anonymous caller is rejected", (await new Client().req("/api/admin/exams")).status === 401);

  // --- exam ownership
  const e1 = (await newExam(t1, "T1 Quiz")).id, e2 = (await newExam(t2, "T2 Quiz")).id;
  const list = (await t1.req("/api/admin/exams")).exams.map((e) => e.title);
  ok("teacher sees only their own exams", list.length === 1 && list[0] === "T1 Quiz", list.join());
  for (const [what, path] of [["details", `/api/admin/exams/${e2}`], ["results", `/api/admin/exams/${e2}/results`], ["report data", `/api/admin/exams/${e2}/report-data`], ["enrollment", `/api/admin/exams/${e2}/enroll`]])
    ok(`teacher cannot open another teacher's exam ${what}`, (await t1.req(path)).status === 404);
  ok("teacher cannot publish another teacher's exam", (await t1.req(`/api/admin/exams/${e2}`, { method: "PATCH", json: { status: "published" } })).status === 404);
  ok("teacher cannot delete another teacher's exam", (await t1.req(`/api/admin/exams/${e2}`, { method: "DELETE" })).status === 404);
  ok("super admin sees both exams", (await sa.req("/api/admin/exams")).exams.filter((e) => /^T[12] Quiz$/.test(e.title)).length >= 2);

  // --- student lists
  const A = (n) => `A${n}-${run}`, Bs = (n) => `B${n}-${run}`;
  ok("teacher 1 uploads class A", (await upload(t1, [`${A(1)},Alice One,`, `${A(2)},Alice Two,`, `${A(3)},Alice Three,`])).created === 3);
  ok("teacher 2 uploads class B", (await upload(t2, [`${Bs(1)},Bob One,`, `${Bs(2)},Bob Two,`])).created === 2);
  ok("teacher 1 sees only class A", ids(await t1.req("/api/admin/students")) === "A1,A2,A3");
  ok("teacher 2 sees only class B", ids(await t2.req("/api/admin/students")) === "B1,B2");
  ok("searching for another teacher's student by name finds nothing", (await t1.req("/api/admin/students?q=Bob")).total === 0);
  ok("searching for another teacher's student by ID finds nothing", (await t1.req(`/api/admin/students?q=${Bs(1)}`)).total === 0);
  const b1 = sql(`select id from "Student" where "studentId"='${Bs(1)}'`);
  ok("teacher cannot edit another teacher's student", (await t1.req(`/api/admin/students/${b1}`, { method: "PATCH", json: { name: "Hacked" } })).status === 404);
  ok("teacher cannot remove another teacher's student", (await t1.req(`/api/admin/students/${b1}`, { method: "DELETE" })).status === 404);
  ok("the student record is untouched", sql(`select name from "Student" where id='${b1}'`) === "Bob One");

  // --- guessing IDs
  let r = await t1.req("/api/admin/students", { json: { studentId: Bs(1), name: "Wrong Name" } });
  ok("guessing an existing ID with a wrong name is refused", !r.ok && /different student/.test(r.error));
  ok("...and nothing was linked", ids(await t1.req("/api/admin/students")) === "A1,A2,A3");
  r = await upload(t1, [`${Bs(2)},Wrong Name,`]);
  ok("uploading an existing ID with a wrong name is ignored", r.errors?.some((e) => /different student/.test(e)) && ids(await t1.req("/api/admin/students")) === "A1,A2,A3");

  // --- enrollment only from own list
  r = await t1.req(`/api/admin/exams/${e1}/enroll`, { json: { mode: "ids", text: `${A(1)} ${Bs(1)} ${Bs(2)}` } });
  ok("pasting other teachers' IDs enrolls only own students", r.enrolledNow === 1 && r.unknown?.length === 2);
  await t1.req(`/api/admin/exams/${e1}/enroll`, { json: { mode: "all" } });
  ok("'enroll all' means all MY students", Number(sql(`select count(*) from "ExamStudent" where "examId"='${e1}'`)) === 3);

  // --- shared students
  r = await t1.req("/api/admin/students", { json: { studentId: Bs(1), name: "bob   one" } });
  ok("a teacher who knows the right name can link an existing student", r.ok && r.linked);
  ok("shared student cannot be edited by a teacher", (await t1.req(`/api/admin/students/${b1}`, { method: "PATCH", json: { name: "X" } })).status === 403);
  ok("shared student cannot be edited by the other teacher either", (await t2.req(`/api/admin/students/${b1}`, { method: "PATCH", json: { name: "X" } })).status === 403);
  ok("super admin can edit a shared student", (await sa.req(`/api/admin/students/${b1}`, { method: "PATCH", json: { name: "Bob One" } })).ok);
  r = await t1.req(`/api/admin/students/${b1}`, { method: "DELETE" });
  ok("teacher 'Remove' only removes from their own list", r.ok && r.removedFromListOnly && ids(await t2.req("/api/admin/students")) === "B1,B2" && ids(await t1.req("/api/admin/students")) === "A1,A2,A3");
  const a1 = sql(`select id from "Student" where "studentId"='${A(1)}'`);
  ok("super admin delete removes the student everywhere", (await sa.req(`/api/admin/students/${a1}`, { method: "DELETE" })).ok && ids(await t1.req("/api/admin/students")) === "A2,A3");

  // --- revocation
  const tid = sql(`select id from "Admin" where email='${mail(1)}'`);
  ok("super admin disables a teacher", (await sa.req(`/api/admin/admins/${tid}`, { method: "PATCH", json: { active: false } })).ok);
  ok("a disabled teacher's open session stops working at once", (await t1.req("/api/admin/exams")).status === 401);

  const failed = results.filter((x) => !x).length;
  console.log(failed ? `SOME FAILED (${failed})` : `ALL PASSED (${results.length} checks)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(1); });

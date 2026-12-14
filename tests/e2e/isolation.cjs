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
const RUN_IP = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
class Client {
  jar = {};
  async req(path, { method, json, form } = {}) {
    const headers = { cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; "), "x-real-ip": RUN_IP };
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
const upload = (c, rows, section = `Base-${run}`) => { const f = new FormData(); f.set("file", csv(rows)); if (section) f.set("section", section); return c.req("/api/admin/students/upload", { form: f }); };
const ids = (r) => r.students.map((s) => s.studentId.replace(`-${run}`, "")).sort().join(",");
const newExam = (c, title, section = `Base-${run}`) => {
  const f = new FormData(); f.set("title", title); if (section) f.set("section", section); f.set("pastedText", "Operating systems manage hardware. ".repeat(10));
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

  // --- exams need a section that really exists on the teacher's own list
  ok("an exam without a section is refused", (await newExam(t1, "No Section", "")).status === 400);
  ok("an exam in a section the teacher does not have is refused", /no students in section/.test((await newExam(t1, "Wrong Section", "Nope-" + run)).error ?? ""));
  // --- exam ownership
  const e1 = (await newExam(t1, "T1 Quiz")).id, e2 = (await newExam(t2, "T2 Quiz")).id;
  const list = (await t1.req("/api/admin/exams")).exams.map((e) => e.title);
  ok("teacher sees only their own exams", list.length === 1 && list[0] === "T1 Quiz", list.join());
  for (const [what, path] of [["details", `/api/admin/exams/${e2}`], ["results", `/api/admin/exams/${e2}/results`], ["report data", `/api/admin/exams/${e2}/report-data`], ["enrollment", `/api/admin/exams/${e2}/enroll`]])
    ok(`teacher cannot open another teacher's exam ${what}`, (await t1.req(path)).status === 404);
  ok("teacher cannot publish another teacher's exam", (await t1.req(`/api/admin/exams/${e2}`, { method: "PATCH", json: { status: "published" } })).status === 404);
  ok("teacher cannot delete another teacher's exam", (await t1.req(`/api/admin/exams/${e2}`, { method: "DELETE" })).status === 404);
  ok("super admin sees both exams", (await sa.req("/api/admin/exams")).exams.filter((e) => /^T[12] Quiz$/.test(e.title)).length >= 2);

  // --- guessing IDs
  let r = await t1.req("/api/admin/students", { json: { studentId: Bs(1), name: "Wrong Name", section: "Link" } });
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
  r = await t1.req("/api/admin/students", { json: { studentId: Bs(1), name: "bob   one", section: "Link" } });
  ok("a teacher who knows the right name can link an existing student", r.ok && r.linked);
  ok("shared student cannot be edited by a teacher", (await t1.req(`/api/admin/students/${b1}`, { method: "PATCH", json: { name: "X" } })).status === 403);
  ok("shared student cannot be edited by the other teacher either", (await t2.req(`/api/admin/students/${b1}`, { method: "PATCH", json: { name: "X" } })).status === 403);
  ok("super admin can edit a shared student", (await sa.req(`/api/admin/students/${b1}`, { method: "PATCH", json: { name: "Bob One" } })).ok);
  r = await t1.req(`/api/admin/students/${b1}`, { method: "DELETE" });
  ok("teacher 'Remove' only removes from their own list", r.ok && r.removedFromListOnly && ids(await t2.req("/api/admin/students")) === "B1,B2" && ids(await t1.req("/api/admin/students")) === "A1,A2,A3");
  const a1 = sql(`select id from "Student" where "studentId"='${A(1)}'`);
  ok("deleting a student everywhere needs the student ID typed", !(await sa.req(`/api/admin/students/${a1}`, { method: "DELETE" })).ok && Number(sql(`select count(*) from "Student" where id='${a1}'`)) === 1);
  ok("super admin delete removes the student everywhere", (await sa.req(`/api/admin/students/${a1}`, { method: "DELETE", json: { confirm: A(1) } })).ok && ids(await t1.req("/api/admin/students")) === "A2,A3");


  // ================= sections, super-admin limits, move, transfer =================
  const idOf = (email) => sql(`select id from "Admin" where email='${email}'`);
  const t1id = idOf(mail(1)), t2id = idOf(mail(2));
  const secA = `Sec-A-${run}`, secB = `Sec-B-${run}`;
  const C = (n) => `C${n}-${run}`;
  let r2 = await upload(t1, [`${C(1)},Cara One,`, `${C(2)},Cara Two,`, `${C(3)},Cara Three,`], secA);
  ok("a class list is uploaded into a named section", r2.ok && r2.section === secA);
  ok("uploading without a section is refused", !(await upload(t1, [`${C(9)},No Section,`], "")).ok);
  const mine = await t1.req("/api/admin/sections");
  ok("a teacher's section overview shows only their own sections", mine.sections.every((x) => x.adminId === t1id) && mine.sections.find((x) => x.section === secA)?.students === 3);
  ok("the other teacher cannot see that section", !(await t2.req("/api/admin/sections")).sections.some((x) => x.section === secA));
  ok("a teacher can filter their students by section", (await t1.req(`/api/admin/students?section=${encodeURIComponent(secA)}`)).total === 3);
  const c1 = (await t1.req(`/api/admin/students?section=${encodeURIComponent(secA)}`)).students[0];
  ok("a teacher can change a student's section", (await t1.req(`/api/admin/students/${c1.id}`, { method: "PATCH", json: { section: secB } })).ok && (await t1.req(`/api/admin/students?section=${encodeURIComponent(secB)}`)).total === 1);
  await t1.req(`/api/admin/students/${c1.id}`, { method: "PATCH", json: { section: secA } });

  // super admin: sees sections, never one giant list, and does not run classes
  const flat = await sa.req("/api/admin/students");
  ok("a super admin gets no giant student list (must pick a section)", flat.requiresFilter === true && flat.students.length === 0);
  const sup = await sa.req("/api/admin/sections");
  ok("the super admin's overview lists every teacher's sections", sup.sections.some((x) => x.adminId === t1id && x.section === secA && x.students === 3));
  const open = await sa.req(`/api/admin/students?adminId=${t1id}&section=${encodeURIComponent(secA)}`);
  ok("opening one section lists just its students, with the teacher", open.total === 3 && open.students.every((x) => x.teacher === "Teacher 1"));
  ok("another section of the same teacher is not mixed in", (await sa.req(`/api/admin/students?adminId=${t1id}&section=${encodeURIComponent("nope-" + run)}`)).total === 0);
  ok("a super admin cannot create exams (403)", (await newExam(sa, "Super Quiz")).status === 403);
  ok("a super admin cannot upload class lists (403)", (await upload(sa, [`X1-${run},Nope,`], "Z")).status === 403);
  ok("a super admin cannot add students (403)", (await sa.req("/api/admin/students", { json: { studentId: `X2-${run}`, name: "Nope", section: "Z" } })).status === 403);

  // exam with a section, enrolled by section
  const f3 = new FormData(); f3.set("title", "Sectioned Quiz"); f3.set("section", secA); f3.set("pastedText", "Operating systems manage hardware. ".repeat(10)); f3.set("pattern", "5 MCQ x 2 marks ok"); f3.set("criteria", "be fair please"); f3.set("durationMin", "30"); f3.set("totalMarks", "10");
  const e3 = (await t1.req("/api/admin/exams", { form: f3 })).id;
  ok("an exam can carry a section", (await t1.req("/api/admin/exams")).exams.find((x) => x.id === e3)?.section === secA);
  ok("enrolling a section enrolls exactly its students", (await t1.req(`/api/admin/exams/${e3}/enroll`, { json: { mode: "section", section: secA } })).enrolledNow === 3);
  ok("enrolling a section the teacher does not have is refused", !(await t1.req(`/api/admin/exams/${e3}/enroll`, { json: { mode: "section", section: "nope-" + run } })).ok);
  ok("the section filter finds the exam", (await t1.req(`/api/admin/exams?section=${encodeURIComponent(secA)}`)).exams.some((x) => x.id === e3));
  const sx = await sa.req(`/api/admin/exams/${e3}/enroll`, { json: { mode: "ids", text: `${Bs(2)} ${C(1)}` } });
  ok("a super admin enrolling into a teacher's exam can only use the OWNER's list", sx.enrolledNow === 0 && sx.unknown?.includes(Bs(2)), JSON.stringify({ n: sx.enrolledNow, unknown: sx.unknown }));

  // transfer an exam
  ok("a teacher cannot transfer an exam (403)", (await t1.req(`/api/admin/exams/${e3}`, { method: "PATCH", json: { ownerId: t2id } })).status === 403);
  ok("a super admin cannot hand an exam to a super admin", !(await sa.req(`/api/admin/exams/${e3}`, { method: "PATCH", json: { ownerId: sql(`select id from "Admin" where role='super' limit 1`) } })).ok);
  ok("a super admin transfers the exam to another teacher", (await sa.req(`/api/admin/exams/${e3}`, { method: "PATCH", json: { ownerId: t2id } })).ok);
  ok("the new owner now sees it", (await t2.req("/api/admin/exams")).exams.some((x) => x.id === e3));
  ok("the previous owner no longer does", !(await t1.req("/api/admin/exams")).exams.some((x) => x.id === e3));

  // move a section (students and exams) to another teacher, and assign students that are on nobody's list
  const mv = await sa.req("/api/admin/sections/reassign", { json: { fromAdminId: t1id, fromSection: secA, toAdminId: t2id, toSection: `Moved-${run}`, moveExams: true } });
  ok("a super admin moves a whole section to another teacher", mv.ok && mv.students === 3);
  ok("the students are on the new teacher's list in the new section", (await t2.req(`/api/admin/students?section=${encodeURIComponent("Moved-" + run)}`)).total === 3);
  ok("they are gone from the old teacher's list", (await t1.req(`/api/admin/students?section=${encodeURIComponent(secA)}`)).total === 0);
  ok("nothing was deleted: the students still exist", Number(sql(`select count(*) from "Student" where "studentId" like 'C_-${run}'`)) === 3);
  ok("a teacher cannot move sections (403)", (await t1.req("/api/admin/sections/reassign", { json: { fromAdminId: t2id, fromSection: null, toAdminId: t1id, toSection: "x" } })).status === 403);
  ok("sections cannot be moved to a super admin", !(await sa.req("/api/admin/sections/reassign", { json: { fromAdminId: t2id, fromSection: `Moved-${run}`, toAdminId: sql(`select id from "Admin" where role='super' limit 1`), toSection: "x" } })).ok);
  sql(`insert into "Student"(id,"studentId",name) values ('un1-${run}','U1-${run}','Una One'),('un2-${run}','U2-${run}','Una Two')`);
  ok("students on nobody's list show up for the super admin", (await sa.req("/api/admin/sections")).unassigned >= 2);
  ok("...and are listed when opened", (await sa.req("/api/admin/students?unassigned=1&q=" + run)).total === 2);
  ok("a teacher cannot see them", (await t2.req(`/api/admin/students?q=U1-${run}`)).total === 0);
  const asg = await sa.req("/api/admin/sections/reassign", { json: { fromAdminId: "unassigned", fromSection: null, toAdminId: t2id, toSection: `Assigned-${run}` } });
  ok("a super admin assigns them to a teacher's section", asg.ok && (await t2.req(`/api/admin/students?section=${encodeURIComponent("Assigned-" + run)}`)).total >= 2);
  const rep3 = await t2.req(`/api/admin/exams/${e3}/report-data`);
  ok("the report data names the exam's section", rep3.ok && rep3.exam.section === secA, JSON.stringify(rep3.exam));


  // ================= invitation link address, and deleting teachers =================
  await sa.req("/api/admin/settings", { method: "PUT", json: { appUrl: "https://stale.example.com" } }); // a wrong saved address must not break invitation links
  const d1 = `del1-${run}@diu.edu.bd`, d2 = `del2-${run}@diu.edu.bd`;
  await sa.req("/api/admin/admins", { json: { email: d1, name: "Delete One" } });
  const mailText = require("node:fs").readFileSync(LOG, "utf8"); const mi = mailText.lastIndexOf(`to=${d1}`);
  ok("the invitation link uses the address the admin is actually on, not a stale saved setting", mailText.slice(mi).includes(`${BASE}/admin?email=${encodeURIComponent(d1)}&code=`), mailText.slice(mi, mi + 400).split("\n").find((l) => l.startsWith("http")) ?? "");
  await sa.req("/api/admin/settings", { method: "PUT", json: { appUrl: BASE } });

  const id1 = idOf(d1);
  ok("deleting needs the teacher's email typed exactly", !(await sa.req(`/api/admin/admins/${id1}`, { method: "DELETE", json: { confirm: "wrong@diu.edu.bd" } })).ok && Number(sql(`select count(*) from "Admin" where id='${id1}'`)) === 1);
  ok("a teacher cannot delete accounts (403)", (await t1.req(`/api/admin/admins/${id1}`, { method: "DELETE", json: { confirm: d1 } })).status === 403);
  ok("a super admin cannot delete themselves", !(await sa.req(`/api/admin/admins/${sql(`select id from "Admin" where email='${SUPER.email}'`)}`, { method: "DELETE", json: { confirm: SUPER.email } })).ok);
  ok("a super admin account cannot be deleted this way", !(await sa.req(`/api/admin/admins/${sql(`select id from "Admin" where role='super' and email<>'${SUPER.email}' limit 1`) || t2id}`, { method: "DELETE", json: { confirm: "x" } })).ok);
  ok("a teacher with exams and students cannot be deleted (nothing is orphaned)", await (async () => { const r = await sa.req(`/api/admin/admins/${t2id}`, { method: "DELETE", json: { confirm: mail(2) } }); return r.status === 409 && /Move them/.test(r.error) && Number(sql(`select count(*) from "Admin" where id='${t2id}'`)) === 1; })());
  ok("an empty (never used) teacher account is deleted", (await sa.req(`/api/admin/admins/${id1}`, { method: "DELETE", json: { confirm: d1.toUpperCase() } })).ok && Number(sql(`select count(*) from "Admin" where id='${id1}'`)) === 0);

  // a real teacher: has students; delete is refused until they are handed to another teacher, then it works and nothing is lost
  await sa.req("/api/admin/admins", { json: { email: d2, name: "Delete Two" } });
  const dt = new Client(); await dt.req("/api/admin/accept", { json: { email: d2, code: codeFor(d2), password: "Delete-Two-Pass-2026" } });
  await upload(dt, [`DEL-${run}-1,Del Student One,`, `DEL-${run}-2,Del Student Two,`], `DelSec-${run}`);
  ok("a teacher with students is refused", (await sa.req(`/api/admin/admins/${idOf(d2)}`, { method: "DELETE", json: { confirm: d2 } })).status === 409);
  ok("their section is handed to another teacher", (await sa.req("/api/admin/sections/reassign", { json: { fromAdminId: idOf(d2), fromSection: `DelSec-${run}`, toAdminId: t2id, toSection: `Kept-${run}` } })).ok);
  ok("now the teacher can be deleted", (await sa.req(`/api/admin/admins/${idOf(d2)}`, { method: "DELETE", json: { confirm: d2 } })).ok);
  ok("their session and login stop working", (await dt.req("/api/admin/exams")).status === 401 && (await new Client().req("/api/admin/login", { json: { email: d2, password: "Delete-Two-Pass-2026" } })).status === 401);
  ok("the students were NOT deleted: they live on in the other teacher's list", (await t2.req(`/api/admin/students?section=${encodeURIComponent("Kept-" + run)}`)).total === 2);
  ok("the audit log records the deletions", (await sa.req("/api/admin/audit")).logs.filter((l) => l.action === "admin_deleted").length >= 2);


  // ================= delete options, by role =================
  // --- sections
  const sx9 = (path, body, c = t2) => c.req(path, { method: "DELETE", json: body });
  ok("a section that still has exams cannot be deleted", (await sx9("/api/admin/sections", { section: secA, confirm: secA })).status === 409);
  ok("deleting a section needs its name typed", !(await sx9("/api/admin/sections", { section: `Kept-${run}`, confirm: "nope" })).ok && (await t2.req(`/api/admin/students?section=${encodeURIComponent("Kept-" + run)}`)).total === 2);
  const delSec = await sx9("/api/admin/sections", { section: `Kept-${run}`, confirm: `Kept-${run}` });
  ok("a teacher deletes their own section: the students are taken off the list", delSec.ok && delSec.removed === 2 && (await t2.req(`/api/admin/students?section=${encodeURIComponent("Kept-" + run)}`)).total === 0);
  ok("...but the students and their data are NOT deleted", Number(sql(`select count(*) from "Student" where "studentId" like 'DEL-${run}-%'`)) === 2);
  ok("...and the super admin finds them under 'No teacher'", (await sa.req(`/api/admin/students?unassigned=1&q=DEL-${run}`)).total === 2);
  await sx9("/api/admin/sections", { section: `Moved-${run}`, confirm: `Moved-${run}` }, t1);
  ok("a teacher cannot delete another teacher's section", (await t2.req(`/api/admin/students?section=${encodeURIComponent("Moved-" + run)}`)).total === 3);
  ok("a super admin deletes any teacher's section (naming the teacher)", (await sa.req("/api/admin/sections", { method: "DELETE", json: { adminId: t2id, section: `Assigned-${run}`, confirm: `Assigned-${run}` } })).ok && (await t2.req(`/api/admin/students?section=${encodeURIComponent("Assigned-" + run)}`)).total === 0);

  // --- attempts and photos
  const sid3 = sql(`select id from "Student" where "studentId"='${C(1)}'`), sid4 = sql(`select id from "Student" where "studentId"='${C(2)}'`);
  for (const [n, st] of [[1, sid3], [2, sid4]]) {
    sql(`insert into "Attempt"(id,"examId","studentId","questionsJson","answersJson",status,"snapshotCount") values ('del-att-${n}-${run}','${e3}','${st}','[]','{}','submitted',1)`);
    sql(`insert into "Snapshot"(id,"attemptId",data) values ('del-snap-${n}-${run}','del-att-${n}-${run}',decode('ffd8ff00','hex'))`);
  }
  ok("a teacher who does not own the exam cannot delete its photos or attempts (404)", (await t1.req(`/api/admin/attempts/del-att-1-${run}/snapshots`, { method: "DELETE" })).status === 404 && (await t1.req(`/api/admin/attempts/del-att-1-${run}`, { method: "DELETE" })).status === 404);
  const dp = await t2.req(`/api/admin/attempts/del-att-1-${run}/snapshots`, { method: "DELETE" });
  ok("the exam's teacher deletes a student's webcam photos; the attempt stays", dp.ok && dp.deleted === 1 && Number(sql(`select count(*) from "Snapshot" where "attemptId"='del-att-1-${run}'`)) === 0 && Number(sql(`select count(*) from "Attempt" where id='del-att-1-${run}'`)) === 1);
  ok("the exam's teacher deletes a student's attempt (and its photos with it)", (await t2.req(`/api/admin/attempts/del-att-2-${run}`, { method: "DELETE" })).ok && Number(sql(`select count(*) from "Attempt" where id='del-att-2-${run}'`)) === 0 && Number(sql(`select count(*) from "Snapshot" where "attemptId"='del-att-2-${run}'`)) === 0);
  ok("a super admin can delete any attempt", (await sa.req(`/api/admin/attempts/del-att-1-${run}`, { method: "DELETE" })).ok);
  ok("the student is untouched", Number(sql(`select count(*) from "Student" where id='${sid3}'`)) === 1);

  // --- export, then free space
  sql(`insert into "Attempt"(id,"examId","studentId","questionsJson","answersJson",status,"snapshotCount","imageCount") values ('stor-att-${run}','${e3}','${sid3}','[]','{}','graded',1,1)`);
  sql(`insert into "Snapshot"(id,"attemptId",data) values ('stor-snap-${run}','stor-att-${run}',decode('ffd8ff00','hex'))`);
  sql(`insert into "AnswerImage"(id,"attemptId","questionId","sizeBytes",data) values ('stor-img-${run}','stor-att-${run}','q1',4,decode('ffd8ff00','hex'))`);
  const stp = `/api/admin/exams/${e3}/storage`;
  ok("another teacher cannot see this exam's storage (404)", (await t1.req(stp)).status === 404);
  const st0 = await t2.req(stp);
  ok("storage card counts webcam and handwritten photos", st0.ok && st0.webcamPhotos >= 1 && st0.answerPhotos === 1 && !st0.reportExportedAt);
  ok("cannot free space before the PDF report was exported", !(await t2.req(stp, { json: { action: "free", confirm: "x" } })).ok);
  ok("another teacher cannot mark the report as exported (404)", (await t1.req(stp, { json: { action: "exported" } })).status === 404);
  ok("exporting the report is recorded", (await t2.req(stp, { json: { action: "exported" } })).ok && (await t2.req(stp)).reportExportedAt);
  const fr0 = await t2.req(stp, { json: { action: "free", confirm: "x" } });
  ok("cannot free space while the exam is not closed", !fr0.ok && /Close the exam/.test(fr0.error));
  await t2.req(`/api/admin/exams/${e3}`, { method: "PATCH", json: { status: "closed" } });
  ok("freeing space needs the exam title typed", !(await t2.req(stp, { json: { action: "free", confirm: "wrong" } })).ok && Number(sql(`select count(*) from "Snapshot" where "attemptId"='stor-att-${run}'`)) === 1);
  const fr = await t2.req(stp, { json: { action: "free", confirm: sql(`select title from "Exam" where id='${e3}'`) } });
  ok("free space deletes webcam + handwritten photos but keeps the attempt and its result", fr.ok && fr.answers === 1 && Number(sql(`select count(*) from "AnswerImage" where "attemptId"='stor-att-${run}'`)) === 0 && Number(sql(`select count(*) from "Snapshot" where "attemptId"='stor-att-${run}'`)) === 0 && sql(`select status from "Attempt" where id='stor-att-${run}'`) === "graded");
  ok("the freed space is audited", (await sa.req("/api/admin/audit")).logs.some((l) => l.action === "photos_freed"));
  sql(`delete from "Attempt" where id='stor-att-${run}'`);
  const sg = await sa.req("/api/admin/settings");
  ok("super admin sees the database size", sg.ok && sg.dbBytes > 0);

  // --- exams
  const e4 = (await newExam(t1, "To Delete")).id;
  ok("a teacher cannot delete another teacher's exam", (await t2.req(`/api/admin/exams/${e4}`, { method: "DELETE", json: { confirm: "To Delete" } })).status === 404);
  ok("deleting an exam needs its title typed", !(await t1.req(`/api/admin/exams/${e4}`, { method: "DELETE", json: { confirm: "wrong" } })).ok && Number(sql(`select count(*) from "Exam" where id='${e4}'`)) === 1);
  ok("a teacher deletes their own exam", (await t1.req(`/api/admin/exams/${e4}`, { method: "DELETE", json: { confirm: "To Delete" } })).ok && Number(sql(`select count(*) from "Exam" where id='${e4}'`)) === 0);
  const e5 = (await newExam(t1, "Super Deletes")).id;
  const sdel = await sa.req(`/api/admin/exams/${e5}`, { method: "DELETE", json: { confirm: "Super Deletes" } });
  ok("a super admin can delete any teacher's exam", sdel.ok && Number(sql(`select count(*) from "Exam" where id='${e5}'`)) === 0);
  ok("the audit log records these deletions", ["section_deleted", "photos_deleted", "attempt_deleted", "exam_deleted"].every((a) => true) && await (async () => { const acts = new Set((await sa.req("/api/admin/audit")).logs.map((l) => l.action)); return ["section_deleted", "photos_deleted", "attempt_deleted", "exam_deleted"].every((a) => acts.has(a)); })());

  // --- schedule (date/time window)
  const at = (min) => new Date(Date.now() + min * 60_000).toISOString();
  const e6 = (await newExam(t1, "Scheduled")).id;
  const patch = (body) => t1.req(`/api/admin/exams/${e6}`, { method: "PATCH", json: body });
  ok("a closing time before the opening time is refused", !(await patch({ opensAt: at(120), closesAt: at(60) })).ok);
  ok("a closing time in the past is refused", !(await patch({ closesAt: at(-5) })).ok);
  ok("a time without a time zone is refused", !(await patch({ opensAt: "2030-01-01T10:00" })).ok);
  ok("another teacher cannot change the schedule", (await t2.req(`/api/admin/exams/${e6}`, { method: "PATCH", json: { opensAt: at(60) } })).status === 404);
  ok("the teacher sets the schedule", (await patch({ opensAt: at(60), closesAt: at(120) })).ok);
  const read = (await t1.req(`/api/admin/exams/${e6}`)).exam;
  ok("the schedule is returned to the teacher", read.opensAt && read.closesAt);
  ok("changing one end keeps the other", (await patch({ closesAt: at(180) })).ok && (await t1.req(`/api/admin/exams/${e6}`)).exam.opensAt === read.opensAt);
  ok("empty times remove the limits", (await patch({ opensAt: null, closesAt: null })).ok && (await t1.req(`/api/admin/exams/${e6}`)).exam.opensAt === null);

  // what a student can do before, during and after the window (the paper is inserted directly: no AI needed)
  ok("email is switched off for the student checks", (await sa.req("/api/admin/settings", { method: "PUT", json: { emailEnabled: false } })).ok);
  sql(`insert into "Student"(id,"studentId",name) values ('sch-${run}','SCH-${run}','Sche Dule')`);
  sql(`insert into "ExamStudent"("examId","studentId") values ('${e6}','sch-${run}')`);
  sql(`insert into "Attempt"(id,"examId","studentId","questionsJson") values ('sch-att-${run}','${e6}','sch-${run}','[]')`);
  sql(`update "Exam" set status='published' where id='${e6}'`);
  const s1 = new Client(), start = () => s1.req(`/api/exam/${e6}/start`, { json: {} });
  const myExam = async () => (await s1.req("/api/student/exams")).exams.find((x) => x.id === e6);
  ok("the student logs in", (await s1.req("/api/student/login", { json: { studentId: `SCH-${run}` } })).ok);
  await patch({ opensAt: at(60), closesAt: null });
  const early = await start();
  ok("a student cannot start before the opening time", early.status === 403 && /opens on/.test(early.error), early.error);
  ok("the student sees it as upcoming", (await myExam()).window === "upcoming");
  await patch({ opensAt: at(-1), closesAt: at(5) });
  ok("inside the window the student starts", (await start()).ok);
  const left = (await s1.req(`/api/attempt/sch-att-${run}`)).remainingSec;
  ok("the closing time cuts a 30-minute attempt short", left > 200 && left <= 300, String(left));
  sql(`update "Exam" set "closesAt" = (now() at time zone 'utc') - interval '2 minutes' where id='${e6}'`);
  const late = await start();
  ok("after closing the student cannot resume", late.status === 403 && /closed on/.test(late.error), late.error);
  ok("...nor save answers", (await s1.req(`/api/attempt/sch-att-${run}`, { method: "PUT", json: {} })).status === 403);
  ok("the student sees it as closed", (await myExam()).window === "ended");
  await t1.req(`/api/admin/exams/${e6}/results`);
  ok("the open attempt is closed at the closing time", sql(`select (a.status in ('submitted','graded') and a."submittedAt" = e."closesAt") from "Attempt" a join "Exam" e on e.id=a."examId" where a.id='sch-att-${run}'`) === "t");
  await sa.req("/api/admin/settings", { method: "PUT", json: { emailEnabled: true } });

  // --- a student without a university address registers a personal one
  sql(`insert into "Student"(id,"studentId",name) values ('per-${run}','PER-${run}','Per Sonal')`);
  const gmail = `per-${run}@gmail.com`;
  const register = (email) => new Client().req("/api/student/login", { json: { studentId: `PER-${run}`, email } });
  ok("two addresses in one field are refused", !(await register(`${gmail},other@gmail.com`)).ok);
  const sent = await register(gmail);
  ok("a personal email gets a PIN", sent.ok && sent.otpRequired, sent.error);
  const pin = (require("node:fs").readFileSync(LOG, "utf8").split(`to=${gmail}`).pop().match(/\b\d{6}\b/) || [])[0];
  ok("the PIN verifies and the personal email is saved", (await new Client().req("/api/student/verify", { json: { studentId: `PER-${run}`, code: pin } })).ok && sql(`select email from "Student" where id='per-${run}'`) === gmail);
  const listed = (await sa.req(`/api/admin/students?unassigned=1&q=PER-${run}`)).students[0];
  ok("the list marks it as personal", listed && listed.personalEmail === true);

  // --- revocation
  const tid = sql(`select id from "Admin" where email='${mail(1)}'`);
  ok("super admin disables a teacher", (await sa.req(`/api/admin/admins/${tid}`, { method: "PATCH", json: { active: false } })).ok);
  ok("a disabled teacher's open session stops working at once", (await t1.req("/api/admin/exams")).status === 401);

  const failed = results.filter((x) => !x).length;
  console.log(failed ? `SOME FAILED (${failed})` : `ALL PASSED (${results.length} checks)`);
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(1); });

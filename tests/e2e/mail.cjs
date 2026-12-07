/**
 * Mail-sender test: proves that student emails are sent from the responsible TEACHER's own mailbox (their own login,
 * their own From address) and fall back safely. It starts a fake SMTP server that REQUIRES a login and records who logged in.
 *
 * Start the app pointing at that fake server first:
 *   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_SECURE=false SMTP_USER=central@diu.edu.bd SMTP_PASS=central-pass MAIL_FROM=central@diu.edu.bd npx next start -p 3100
 * then:
 *   E2E_BASE=http://localhost:3100 DATABASE_URL=... ADMIN_EMAIL=... ADMIN_PASSWORD=... node tests/e2e/mail.cjs
 */
const { SMTPServer } = require("smtp-server");
const { simpleParser } = require("mailparser");
const { execSync } = require("node:child_process");

const BASE = process.env.E2E_BASE || "http://localhost:3100";
const SUPER = { email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD };
if (!SUPER.email || !SUPER.password || !process.env.DATABASE_URL) { console.error("Set ADMIN_EMAIL, ADMIN_PASSWORD and DATABASE_URL"); process.exit(2); }
const sql = (q) => execSync(`psql "${process.env.DATABASE_URL}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const run = Date.now().toString(36);
const RUN_IP = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;

class Client {
  jar = {};
  async req(path, { method, json, form } = {}) {
    const headers = { cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; "), "x-real-ip": RUN_IP };
    if (json) headers["content-type"] = "application/json";
    const r = await fetch(BASE + path, { method: method ?? (json || form ? "POST" : "GET"), headers, body: form ?? (json ? JSON.stringify(json) : undefined) });
    for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); const k = kv.slice(0, i), v = kv.slice(i + 1); if (/Max-Age=0/i.test(c) || v === "") delete this.jar[k]; else this.jar[k] = v; }
    const body = (r.headers.get("content-type") ?? "").includes("json") ? await r.json() : {};
    return { status: r.status, ...body };
  }
}
const results = [];
const ok = (n, c, x = "") => { results.push(!!c); console.log(c ? "PASS" : "FAIL", n, c ? "" : x); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- fake SMTP server with real logins ----
const accounts = { "central@diu.edu.bd": "central-pass" }; // teachers are added below
const inbox = [];
const server = new SMTPServer({
  secure: false, allowInsecureAuth: true, disabledCommands: ["STARTTLS"], authMethods: ["PLAIN", "LOGIN"],
  onAuth(auth, _s, cb) { accounts[auth.username] && accounts[auth.username] === auth.password ? cb(null, { user: auth.username }) : cb(new Error("Invalid login")); },
  onData(stream, session, cb) { simpleParser(stream).then((m) => { inbox.push({ authUser: session.user, from: m.from?.value?.[0], replyTo: m.replyTo?.value?.[0]?.address, to: m.to?.value?.[0]?.address, subject: m.subject, text: m.text }); cb(); }).catch(cb); },
});
const last = (to) => [...inbox].reverse().find((m) => m.to === to);
const waitFor = async (to, after = 0) => { for (let i = 0; i < 40; i++) { const m = last(to); if (m && inbox.indexOf(m) >= after) return m; await sleep(150); } return null; };

(async () => {
  await new Promise((r) => server.listen(2525, "127.0.0.1", r));
  const sa = new Client(), t1 = new Client(), t2 = new Client();
  ok("super admin logs in", (await sa.req("/api/admin/login", { json: SUPER })).ok);
  await sa.req("/api/admin/settings", { method: "PUT", json: { emailEnabled: true, appUrl: BASE } });
  const e1 = `mt1-${run}@diu.edu.bd`, e2 = `mt2-${run}@diu.edu.bd`;
  accounts[e1] = "teacheroneapppass"; accounts[e2] = "teachertwoapppass"; // Google app passwords are 16 letters, shown in groups of four

  // invitations stay on the central mailbox
  let n = inbox.length;
  await sa.req("/api/admin/admins", { json: { email: e1, name: "Teacher One" } });
  const inv = await waitFor(e1, n);
  ok("a teacher invitation is sent from the central mailbox", inv && inv.authUser === "central@diu.edu.bd" && inv.from.address === "central@diu.edu.bd", JSON.stringify(inv && { u: inv.authUser, f: inv.from }));
  const code1 = (inv.text.match(/code: ([A-Z2-9]{5}-[A-Z2-9]{5})/) || [])[1];
  ok("the teacher accepts", (await t1.req("/api/admin/accept", { json: { email: e1, code: code1, password: "Teacher-One-Pass-2026" } })).ok);
  n = inbox.length; await sa.req("/api/admin/admins", { json: { email: e2, name: "Teacher Two" } });
  const inv2 = await waitFor(e2, n); await t2.req("/api/admin/accept", { json: { email: e2, code: (inv2.text.match(/code: ([A-Z2-9]{5}-[A-Z2-9]{5})/) || [])[1], password: "Teacher-Two-Pass-2026" } });

  // connecting a mailbox
  ok("a super admin cannot connect a mailbox (403)", (await sa.req("/api/admin/me/mail", { method: "PUT", json: { password: "whatever-123" } })).status === 403);
  const bad = await t1.req("/api/admin/me/mail", { method: "PUT", json: { password: "not-the-password" } });
  ok("a wrong app password is refused with a clear explanation", bad.status === 400 && /APP PASSWORD/.test(bad.error), bad.error);
  ok("...and nothing is stored", (await t1.req("/api/admin/me")).mail.connected === false);
  n = inbox.length;
  const good = await t1.req("/api/admin/me/mail", { method: "PUT", json: { password: "teac heron eapp pass" } }); // typed in groups of four: the spaces are ignored
  ok("the right app password (typed with a space) connects the mailbox", good.ok);
  const test = await waitFor(e1, n);
  ok("a test email was sent to the teacher AS the teacher (logged in with their own account)", test && test.authUser === e1 && test.from.address === e1, JSON.stringify(test && { u: test.authUser, f: test.from }));
  const stored = sql(`select "mailPasswordEnc" from "Admin" where email='${e1}'`);
  ok("the password is stored encrypted, not in plain text", stored.startsWith("v1.") && !stored.includes("teacheroneapp"));
  const me = JSON.stringify(await t1.req("/api/admin/me"));
  ok("no endpoint ever returns the password", !me.includes("teacheroneapp") && !me.includes("v1."));
  ok("another teacher is not connected", (await t2.req("/api/admin/me")).mail.connected === false);

  // a class, an exam, publish: invitations go out as the exam's teacher
  const upload = (c, rows, section) => { const f = new FormData(); f.set("file", new File([["id,name,email", ...rows].join("\n")], "c.csv")); f.set("section", section); return c.req("/api/admin/students/upload", { form: f }); };
  const newExam = (c, title, section) => { const f = new FormData(); for (const [k, v] of Object.entries({ title, section, pastedText: "Operating systems manage hardware. ".repeat(10), pattern: "5 MCQ x 2 marks ok", criteria: "be fair please", durationMin: "30", totalMarks: "10" })) f.set(k, v); return c.req("/api/admin/exams", { form: f }); };
  const s1 = `MS1-${run}`, s2 = `MS2-${run}`, s3 = `MS3-${run}`, mail1 = `ms1-${run}@diu.edu.bd`;
  await upload(t1, [`${s1},Student One,${mail1}`, `${s3},Student Three,`], `A-${run}`);
  await upload(t2, [`${s2},Student Two,`, `${s3},Student Three,`], `B-${run}`); // Student Three is on BOTH teachers' lists
  const ex = (await newExam(t1, "Mail Quiz", `A-${run}`)).id;
  await t1.req(`/api/admin/exams/${ex}/enroll`, { json: { mode: "section", section: `A-${run}` } });
  const tok = sql(`select "accessToken" from "Exam" where id='${ex}'`);
  n = inbox.length; await t1.req(`/api/admin/exams/${ex}`, { method: "PATCH", json: { status: "published" } });
  const exMail = await waitFor(mail1, n);
  ok("the exam invitation to a student is sent from the exam's teacher, logged in as that teacher", exMail && exMail.authUser === e1 && exMail.from.address === e1 && /Mail Quiz/.test(exMail.subject), JSON.stringify(exMail && { u: exMail.authUser, f: exMail.from }));

  // login PINs
  const skipCooldown = (studentId) => sql(`update "Otp" set "createdAt" = "createdAt" - interval '5 minutes' where "studentId" = (select id from "Student" where "studentId"='${studentId}')`); // PINs have a 60 s resend cooldown
  const pinFor = async (studentId, email, token) => { skipCooldown(studentId); const c = new Client(); const b = { studentId, ...(email ? { email } : {}), ...(token ? { examToken: token } : {}) }; const before = inbox.length; const r = await c.req("/api/student/login", { json: b }); return { r, mail: r.otpRequired ? await waitFor(email ?? mail1, before) : null }; };
  let p = await pinFor(s1, null, tok);
  ok("a student's login PIN (via the exam link) comes from the exam's teacher", p.mail && p.mail.authUser === e1 && p.mail.from.address === e1 && /PIN is: \d{6}/.test(p.mail.text), JSON.stringify(p.mail && { u: p.mail.authUser, f: p.mail.from }));
  const m2 = `ms2-${run}@diu.edu.bd`;
  p = await pinFor(s2, m2);
  ok("a student of a teacher WITHOUT a connected mailbox gets the central mailbox with the teacher's name and Reply-To", p.mail && p.mail.authUser === "central@diu.edu.bd" && p.mail.from.address === "central@diu.edu.bd" && /Teacher Two/.test(p.mail.from.name) && p.mail.replyTo === e2, JSON.stringify(p.mail && { u: p.mail.authUser, f: p.mail.from, r: p.mail.replyTo }));
  const m3 = `ms3-${run}@diu.edu.bd`;
  p = await pinFor(s3, m3);
  ok("a student on two teachers' lists (no exam link) gets the plain central mailbox, no teacher guessed", p.mail && p.mail.authUser === "central@diu.edu.bd" && !p.mail.replyTo && !/QuizTaker\)/.test(p.mail.from.name ?? ""), JSON.stringify(p.mail && { f: p.mail.from, r: p.mail.replyTo }));

  // the teacher's mailbox stops working: students still get their PIN, from the central mailbox
  delete accounts[e1];
  await sleep(1100);
  p = await pinFor(s1, null, tok);
  ok("if the teacher's mailbox stops working, the PIN still arrives (central mailbox, Reply-To the teacher)", p.mail && p.mail.authUser === "central@diu.edu.bd" && p.mail.replyTo === e1, JSON.stringify(p.mail && { u: p.mail.authUser, r: p.mail.replyTo }));
  ok("...and the mail log says why", /teacher mailbox failed/.test(sql(`select coalesce(string_agg(error, ' | '), '') from "MailLog" where "toEmail"='${mail1}' and kind='otp'`)));
  accounts[e1] = "teacheroneapppass";

  // disconnect
  ok("a teacher disconnects their mailbox", (await t1.req("/api/admin/me/mail", { method: "DELETE" })).ok && (await t1.req("/api/admin/me")).mail.connected === false);
  await sleep(1100); p = await pinFor(s1, null, tok);
  ok("after disconnecting, mail goes back to the central mailbox", p.mail && p.mail.authUser === "central@diu.edu.bd" && p.mail.replyTo === e1);

  const failed = results.filter((x) => !x).length;
  console.log(failed ? `SOME FAILED (${failed})` : `ALL PASSED (${results.length} checks)`);
  server.close(); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error("CRASH", e); process.exit(1); });

/**
 * Live-exam load test: N students take an exam at the same time (login, open paper, heartbeat every 8 s,
 * occasional violations and webcam photos, submit at the end) and we report response times and errors.
 *
 *   E2E_BASE=http://localhost:3100 DATABASE_URL=postgresql://... ADMIN_EMAIL=... ADMIN_PASSWORD=... \
 *   LOAD_STUDENTS=100 LOAD_SECONDS=60 node tests/load/live-exam.cjs
 *
 * It invites its own teacher account (the code is read from E2E_SERVER_LOG, the file the server's output goes to, which
 * works when no SMTP is configured) and creates its own students and exam (unique per run). Super admins cannot run exams. DATABASE_URL is only used to seed the papers directly
 * (so the test does not depend on the AI). Run it against a TEST deployment, never against a live exam.
 */
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const BASE = process.env.E2E_BASE || "http://localhost:3100";
const N = Number(process.env.LOAD_STUDENTS || 100);
const SECONDS = Number(process.env.LOAD_SECONDS || 60);
const HEARTBEAT_MS = Number(process.env.LOAD_HEARTBEAT_MS || 8000);
const { ADMIN_EMAIL, ADMIN_PASSWORD, DATABASE_URL } = process.env;
if (!ADMIN_EMAIL || !ADMIN_PASSWORD || !DATABASE_URL) { console.error("Set ADMIN_EMAIL, ADMIN_PASSWORD and DATABASE_URL"); process.exit(2); }

const RUN_IP = `10.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`; // own address per run, so repeated runs do not share rate limits
class Client {
  jar = {};
  async req(p, { method, json, form, raw, headers: extra } = {}) {
    const headers = { cookie: Object.entries(this.jar).map(([k, v]) => `${k}=${v}`).join("; "), "x-real-ip": RUN_IP, ...extra };
    if (json) headers["content-type"] = "application/json";
    const t0 = performance.now();
    const r = await fetch(BASE + p, { method: method ?? (json || form || raw ? "POST" : "GET"), headers, body: raw ?? form ?? (json ? JSON.stringify(json) : undefined) });
    const ms = performance.now() - t0;
    for (const c of r.headers.getSetCookie?.() ?? []) { const [kv] = c.split(";"); const i = kv.indexOf("="); this.jar[kv.slice(0, i)] = kv.slice(i + 1); }
    const body = (r.headers.get("content-type") ?? "").includes("json") ? await r.json().catch(() => ({})) : {};
    return { status: r.status, ms, ...body };
  }
}

const sql = (q) => execSync(`psql "${DATABASE_URL}" -At -c "${q.replace(/"/g, '\\"')}"`).toString().trim();
const run = Date.now().toString(36);
const stats = {}; // endpoint -> { ms: [], errors: n }
const record = (name, r) => { const s = (stats[name] ??= { ms: [], errors: 0, statuses: {} }); s.ms.push(r.ms); if (r.status >= 400) { s.errors++; s.statuses[r.status] = (s.statuses[r.status] || 0) + 1; } };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.alloc(9000, 7)]);

(async () => {
  const sa = new Client();
  if (!(await sa.req("/api/admin/login", { json: { email: ADMIN_EMAIL, password: ADMIN_PASSWORD } })).ok) { console.error("admin login failed"); process.exit(2); }
  await sa.req("/api/admin/settings", { method: "PUT", json: { emailEnabled: false } }); // ID-only login for the test

  // a teacher account runs the exam
  const LOG = process.env.E2E_SERVER_LOG;
  if (!LOG) { console.error("Set E2E_SERVER_LOG to the file the server writes its output to"); process.exit(2); }
  const tEmail = `load-${run}@diu.edu.bd`;
  await sa.req("/api/admin/admins", { json: { email: tEmail, name: "Load Teacher" } });
  await sleep(300);
  const log = fs.readFileSync(LOG, "utf8"); const at = log.lastIndexOf(`to=${tEmail}`);
  const code = at < 0 ? null : (log.slice(at).match(/code: ([A-Z2-9]{5}-[A-Z2-9]{5})/) || [])[1];
  const teacher = new Client();
  if (!code || !(await teacher.req("/api/admin/accept", { json: { email: tEmail, code, password: "Load-Teacher-Pass-2026" } })).ok) { console.error("could not create the test teacher"); process.exit(2); }
  const section = `Load-${run}`;

  // --- setup: students, exam, enrollment, papers
  const rows = Array.from({ length: N }, (_, i) => `L${run}-${String(i + 1).padStart(3, "0")},Load Student ${i + 1},`);
  let f = new FormData(); f.set("file", new File([["id,name,email", ...rows].join("\n")], "c.csv")); f.set("section", section);
  await teacher.req("/api/admin/students/upload", { form: f });
  f = new FormData();
  for (const [k, v] of Object.entries({ title: `Load ${run}`, section, pastedText: "Operating systems manage hardware. ".repeat(10), pattern: "20 MCQ x 1 mark ok", criteria: "be fair please", durationMin: "60", totalMarks: "20", maxStrikes: "50", requireCamera: "true" })) f.set(k, v);
  const examId = (await teacher.req("/api/admin/exams", { form: f })).id;
  await teacher.req(`/api/admin/exams/${examId}/enroll`, { json: { mode: "section", section } });
  await teacher.req(`/api/admin/exams/${examId}`, { method: "PATCH", json: { status: "published" } });
  const qs = Array.from({ length: 20 }, (_, i) => ({ id: "q" + (i + 1), type: "mcq", text: `Question ${i + 1}: which option is correct?`, options: ["A", "B", "C", "D"], marks: 1, answerKey: "A", rubric: "exact" }));
  const file = path.join(os.tmpdir(), `load-${run}.sql`);
  fs.writeFileSync(file, `insert into "Attempt"(id,"examId","studentId","questionsJson","answersJson",status,"startedAt") select 'ld'||md5(s.id||'${run}'), '${examId}', s.id, $q$${JSON.stringify(qs)}$q$, '{}', 'in_progress', now() from "Student" s join "ExamStudent" es on es."studentId"=s.id where es."examId"='${examId}';`);
  execSync(`psql "${DATABASE_URL}" -q -f ${file}`);
  console.log(`Set up ${N} students and ${sql(`select count(*) from "Attempt" where "examId"='${examId}'`)} live papers. Running ${SECONDS}s of exam traffic...`);

  // --- N students at once
  const endAt = Date.now() + SECONDS * 1000;
  const student = async (i) => {
    const c = new Client(); const sid = `L${run}-${String(i + 1).padStart(3, "0")}`;
    await sleep(Math.random() * 3000); // students do not all click in the same millisecond
    record("login", await c.req("/api/student/login", { json: { studentId: sid } }));
    const home = await c.req("/api/student/exams"); record("home", home);
    const aid = home.exams?.find((e) => e.id === examId)?.attemptId;
    if (!aid) return;
    record("open paper", await c.req(`/api/attempt/${aid}`));
    let answers = {}, tick = 0, nextPhoto = Date.now() + 3000;
    await sleep(Math.random() * HEARTBEAT_MS); // spread the heartbeats like real clocks drift
    while (Date.now() < endAt) {
      tick++;
      if (tick % 2 === 0) answers = { ...answers, ["q" + (1 + (tick % 20))]: "A" };            // answered a question
      record("heartbeat", await c.req(`/api/attempt/${aid}`, { method: "PUT", json: tick % 2 === 0 ? { answers } : {} }));
      if (tick % 6 === 0) record("violation", await c.req(`/api/attempt/${aid}/event`, { json: { type: "window_blur" } }));
      if (tick % 3 === 0) record("log event", await c.req(`/api/attempt/${aid}/event`, { json: { type: "mouse_left" } }));
      if (Date.now() > nextPhoto) { nextPhoto = Date.now() + 40_000; record("webcam photo", await c.req(`/api/attempt/${aid}/snapshot`, { raw: jpeg, headers: { "content-type": "image/jpeg" } })); }
      await sleep(HEARTBEAT_MS);
    }
    record("submit", await c.req(`/api/attempt/${aid}/submit`, { json: { answers } }));
  };
  const t0 = Date.now();
  await Promise.all(Array.from({ length: N }, (_, i) => student(i)));

  // --- teacher looks at the exam while/after students submit
  record("teacher: results", await teacher.req(`/api/admin/exams/${examId}/results`));
  record("teacher: exam page", await teacher.req(`/api/admin/exams/${examId}`));
  record("teacher: report data", await teacher.req(`/api/admin/exams/${examId}/report-data?photos=6`));

  console.log("\nendpoint".padEnd(22), "calls".padStart(6), "p50 ms".padStart(8), "p95 ms".padStart(8), "max ms".padStart(8), "errors".padStart(7));
  let totalErrors = 0, totalCalls = 0;
  for (const [name, s] of Object.entries(stats)) {
    totalErrors += s.errors; totalCalls += s.ms.length;
    console.log(name.padEnd(21), String(s.ms.length).padStart(6), pct(s.ms, 50).toFixed(0).padStart(8), pct(s.ms, 95).toFixed(0).padStart(8), Math.max(...s.ms).toFixed(0).padStart(8), String(s.errors).padStart(7), s.errors ? JSON.stringify(s.statuses) : "");
  }
  const ok = sql(`select count(*) from "Attempt" where "examId"='${examId}' and status in ('submitted','graded')`);
  console.log(`\n${totalCalls} requests in ${((Date.now() - t0) / 1000).toFixed(0)}s (${(totalCalls / ((Date.now() - t0) / 1000)).toFixed(1)}/s), ${totalErrors} errors; ${ok}/${N} papers submitted.`);
  const heartbeat95 = pct(stats["heartbeat"]?.ms ?? [0], 95);
  const pass = totalErrors === 0 && Number(ok) === N && heartbeat95 < 1000;
  console.log(pass ? "LOAD TEST PASSED" : "LOAD TEST FAILED (errors, unsubmitted papers, or heartbeat p95 >= 1 s)");
  process.exit(pass ? 0 : 1);
})().catch((e) => { console.error("CRASH", e); process.exit(1); });

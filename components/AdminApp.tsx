"use client";
import { useCallback, useEffect, useState } from "react";

async function api(url: string, opt?: { method?: string; json?: object; form?: FormData }) {
  const r = await fetch(url, {
    method: opt?.method ?? (opt?.json || opt?.form ? "POST" : "GET"),
    headers: opt?.json ? { "Content-Type": "application/json" } : undefined,
    body: opt?.form ?? (opt?.json ? JSON.stringify(opt.json) : undefined),
  });
  return r.json().catch(() => ({ ok: false, error: "Server error" }));
}

export default function AdminApp({ authed }: { authed: boolean }) {
  const [ok, setOk] = useState(authed);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [tab, setTab] = useState<"exams" | "students" | "settings">("exams");

  if (!ok) return (
    <div className="wrap" style={{ maxWidth: 420 }}>
      <form className="card" onSubmit={async (e) => { e.preventDefault(); const r = await api("/api/admin/login", { json: { password: pw } }); r.ok ? setOk(true) : setErr(r.error); }}>
        <h1>Admin login</h1>
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
        {err && <div className="err">{err}</div>}
        <div style={{ marginTop: 12 }}><button>Log in</button></div>
      </form>
    </div>
  );
  return (
    <div className="wrap">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>QuizTaker admin</h1>
        <button className="sec small" onClick={async () => { await api("/api/admin/logout", { json: {} }); setOk(false); }}>Log out</button>
      </div>
      <div className="tabs">
        {(["exams", "students", "settings"] as const).map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      {tab === "settings" && <Settings />}
      {tab === "students" && <Students />}
      {tab === "exams" && <Exams />}
    </div>
  );
}

function Settings() {
  const [s, setS] = useState<any>(null);
  const [smtp, setSmtp] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => { const r = await api("/api/admin/settings"); if (r.ok) { setS(r.settings); setSmtp(r.smtpConfigured); setLogs(r.logs); } }, []);
  useEffect(() => { load(); }, [load]);
  if (!s) return null;
  const save = async (patch: object) => { const r = await api("/api/admin/settings", { method: "PUT", json: patch }); setMsg(r.ok ? "Saved" : r.error); load(); };
  return (
    <>
      <div className="card">
        <h2>Email</h2>
        <label className="opt"><input type="checkbox" checked={s.emailEnabled} onChange={(e) => save({ emailEnabled: e.target.checked })} />
          <span><b>Email enabled</b> — sends exam links to students who have an email, and students must register a @diu.edu.bd email on first login and receive an emailed PIN at every login. When off, everyone logs in with ID only.</span></label>
        <label>Sender address (all mail is sent from here)</label>
        <div className="row"><input className="grow" defaultValue={s.mailFrom} id="from" /><button onClick={() => save({ mailFrom: (document.getElementById("from") as HTMLInputElement).value })}>Save</button></div>
        <label>Public site URL (used in exam links)</label>
        <div className="row"><input className="grow" defaultValue={s.appUrl} id="url" /><button onClick={() => save({ appUrl: (document.getElementById("url") as HTMLInputElement).value })}>Save</button></div>
        <p className={smtp ? "okmsg" : "err"}>{smtp ? "SMTP is configured on the server." : "SMTP is NOT configured (SMTP_HOST/SMTP_PASS env). Emails are only logged, not delivered."}</p>
        {msg && <div className="muted">{msg}</div>}
      </div>
      <div className="card"><h2>Recent mail</h2>
        <table><thead><tr><th>When</th><th>To</th><th>Kind</th><th>Result</th></tr></thead><tbody>
          {logs.map((l) => <tr key={l.id}><td>{new Date(l.createdAt).toLocaleString()}</td><td>{l.toEmail}</td><td>{l.kind}</td><td>{l.ok ? <span className="pill good">ok</span> : <span className="pill bad">failed</span>} {l.error}</td></tr>)}
        </tbody></table>
      </div>
    </>
  );
}

function Students() {
  const [list, setList] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => { const r = await api("/api/admin/students"); if (r.ok) setList(r.students); }, []);
  useEffect(() => { load(); }, [load]);
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  async function upload() {
    if (!file) return setMsg("Choose a file first");
    setUploading(true); setMsg("Uploading…");
    const fd = new FormData(); fd.append("file", file);
    const r = await api("/api/admin/students/upload", { form: fd });
    setUploading(false);
    setMsg(r.ok ? `Done: ${r.created} added, ${r.updated} updated, emails added/changed ${r.emailChanged}. ${r.errors?.join("; ") ?? ""}` : r.error);
    if (r.ok) { setFile(null); (document.getElementById("rosterFile") as HTMLInputElement).value = ""; }
    load();
  }
  async function addOne(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await api("/api/admin/students", { json: { studentId: f.get("studentId"), name: f.get("name"), email: f.get("email") } });
    setMsg(r.ok ? "Student added" : r.error);
    if (r.ok) { (e.target as HTMLFormElement).reset(); load(); }
  }
  async function setEmail(s: any) {
    const email = prompt(`Email for ${s.name} (empty to remove):`, s.email ?? "");
    if (email === null) return;
    const r = await api(`/api/admin/students/${s.id}`, { method: "PATCH", json: { email } });
    setMsg(r.ok ? "Updated" : r.error); load();
  }
  return (
    <div className="card">
      <h2>Students ({list.length})</h2>
      <p className="muted">Upload the teacher-portal student list <b>PDF</b>, or a CSV/XLSX with columns <code>id, name, email</code> (email optional, must end with @diu.edu.bd or @s.diu.edu.bd). Students without an email register it themselves at first login. Re-uploading updates names/emails; a new or changed email automatically gets the link of every published exam (if email is enabled).</p>
      <div className="row">
        <input id="rosterFile" className="grow" type="file" accept=".pdf,.csv,.xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <button disabled={!file || uploading} onClick={upload}>{uploading ? "Uploading…" : "Upload list"}</button>
      </div>
      <form className="row" onSubmit={addOne} style={{ margin: "12px 0" }}>
        <input className="grow" name="studentId" placeholder="Student ID" required />
        <input className="grow" name="name" placeholder="Name" required />
        <input className="grow" name="email" type="email" placeholder="Email (optional)" />
        <button>Add student</button>
      </form>
      {msg && <div className="muted" style={{ margin: "8px 0" }}>{msg}</div>}
      <table><thead><tr><th>ID</th><th>Name</th><th>Email</th><th /></tr></thead><tbody>
        {list.map((s) => <tr key={s.id}><td>{s.studentId}</td><td>{s.name}</td><td>{s.email ?? <span className="muted">—</span>}</td>
          <td><button className="sec small" onClick={() => setEmail(s)}>Edit email</button> <button className="danger small" onClick={async () => { if (confirm("Delete student and their attempts?")) { await api(`/api/admin/students/${s.id}`, { method: "DELETE" }); load(); } }}>Delete</button></td></tr>)}
      </tbody></table>
    </div>
  );
}

function Exams() {
  const [list, setList] = useState<any[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await api("/api/admin/exams"); if (r.ok) setList(r.exams); }, []);
  useEffect(() => { load(); }, [load]);
  if (sel) return <ExamDetail id={sel} back={() => { setSel(null); load(); }} />;
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg("Extracting sources…");
    const fd = new FormData(e.currentTarget);
    fd.set("autoDisqualify", String(fd.get("autoDisqualify") === "on"));
    fd.set("requireCamera", String(fd.get("requireCamera") === "on"));
    const r = await api("/api/admin/exams", { form: fd });
    setBusy(false);
    if (r.ok) { setMsg(`Created. Source text: ${r.chars} chars${r.truncated ? " (truncated)" : ""}.`); (e.target as HTMLFormElement).reset(); load(); } else setMsg(r.error);
  }
  return (
    <>
      <div className="card"><h2>Exams</h2>
        <table><thead><tr><th>Title</th><th>Status</th><th>Time</th><th>Marks</th><th>Attempts</th><th /></tr></thead><tbody>
          {list.map((x) => <tr key={x.id}><td>{x.title}</td><td><span className={"pill " + (x.status === "published" ? "good" : "")}>{x.status}</span></td><td>{x.durationMin}m</td><td>{x.totalMarks}</td><td>{x._count.attempts}</td><td><button className="small" onClick={() => setSel(x.id)}>Manage</button></td></tr>)}
        </tbody></table>
      </div>
      <form className="card" onSubmit={create}>
        <h2>Create exam</h2>
        <label>Title</label><input name="title" required />
        <label>Source material (slides, PDFs, DOCX, TXT)</label><input name="files" type="file" multiple accept=".pdf,.pptx,.docx,.txt,.md" />
        <label>…or paste text</label><textarea name="pastedText" />
        <label>Question pattern & marks distribution</label>
        <textarea name="pattern" required placeholder="e.g. 10 MCQ × 2 marks, 5 short answers × 6 marks, 2 long answers × 15 marks. Chapters 1–4. Medium difficulty." />
        <label>Evaluation criteria</label>
        <textarea name="criteria" required placeholder="e.g. Award partial marks for correct reasoning. Deduct for factual errors. Long answers: 40% accuracy, 30% depth, 30% clarity." />
        <div className="row">
          <div className="grow"><label>Duration (min)</label><input name="durationMin" type="number" defaultValue={60} min={1} required /></div>
          <div className="grow"><label>Total marks</label><input name="totalMarks" type="number" defaultValue={100} min={1} required /></div>
          <div className="grow"><label>Max violations</label><input name="maxStrikes" type="number" defaultValue={3} min={1} required /></div>
        </div>
        <label className="opt"><input type="checkbox" name="requireCamera" />Require webcam (optional: students must allow their camera; a photo every 30-50 s is saved for your review. Leave unticked for no camera at all.)</label>
        <label className="opt"><input type="checkbox" name="autoDisqualify" />Auto-disqualify when max violations is reached (otherwise only flagged for review)</label>
        {msg && <div className="muted">{msg}</div>}
        <div style={{ marginTop: 12 }}><button disabled={busy}>Create exam</button></div>
      </form>
    </>
  );
}

function ExamDetail({ id, back }: { id: string; back: () => void }) {
  const [d, setD] = useState<any>(null);
  const [results, setResults] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<any>(null);
  const load = useCallback(async () => {
    const [a, b] = await Promise.all([api(`/api/admin/exams/${id}`), api(`/api/admin/exams/${id}/results`)]);
    if (a.ok) setD(a); if (b.ok) setResults(b.attempts);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!d) return null;
  const e = d.exam;
  const link = `${typeof window !== "undefined" ? window.location.origin : ""}/exam/${e.accessToken}`;
  async function run(label: string, fn: () => Promise<any>) { setBusy(true); setMsg(label + "…"); const r = await fn(); setBusy(false); setMsg(r.ok ? (r.errors?.length ? label + ": PROBLEM. " : label + ": done. ") + (r.result ? JSON.stringify(r.result) : r.generated !== undefined ? `generated ${r.generated}, already had ${r.skipped}, still missing ${r.remaining}. ${r.errors.join("; ") || ""}` : r.invites ? JSON.stringify(r.invites) : "") : r.error); load(); }
  if (view) return <AttemptView id={view} back={() => { setView(null); load(); }} total={e.totalMarks} />;
  return (
    <>
      <div className="card">
        <div className="row"><button className="sec small" onClick={back}>← Back</button><h2 className="grow" style={{ margin: 0 }}>{e.title}</h2><span className={"pill " + (e.status === "published" ? "good" : "")}>{e.status}</span></div>
        <div className="row" style={{ margin: "8px 0" }}>
          <label className="opt"><input type="checkbox" checked={e.requireCamera} onChange={(ev) => run("Update", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { requireCamera: ev.target.checked } }))} />Require webcam</label>
          <label className="opt"><input type="checkbox" checked={e.autoDisqualify} onChange={(ev) => run("Update", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { autoDisqualify: ev.target.checked } }))} />Auto-disqualify at max violations ({e.maxStrikes})</label>
        </div>
        <p className="muted">Exam link (students still must log in): <code>{link}</code></p>
        <div className="row">
          {e.status !== "published" && <button disabled={busy} onClick={() => run("Publish", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { status: "published" } }))}>Publish (and email links)</button>}
          {e.status === "published" && <button className="sec" disabled={busy} onClick={() => run("Close", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { status: "closed" } }))}>Close exam</button>}
          <button className="sec" disabled={busy} onClick={() => run("Generate papers", () => api(`/api/admin/exams/${id}/generate`, { method: "POST", json: {} }))}>Generate unique papers for all students</button>
          <button className="danger" disabled={busy} onClick={() => confirm("Delete exam and all attempts?") && api(`/api/admin/exams/${id}`, { method: "DELETE" }).then(back)}>Delete</button>
        </div>
        {msg && <div className="muted" style={{ marginTop: 10 }}>{msg}</div>}
      </div>
      <div className="card">
        <div className="row" style={{ justifyContent: "space-between" }}><h2>Email invites</h2>
          <button disabled={busy} onClick={() => run("Send pending invites", () => api(`/api/admin/exams/${id}/invites`, { json: {} }))}>Send all unsent / failed</button></div>
        <p className="muted">If a student's email is added or changed later, the link is re-sent to the new address automatically (when email is enabled and the exam is published).</p>
        <table><thead><tr><th>ID</th><th>Name</th><th>Email</th><th>Status</th><th /></tr></thead><tbody>
          {d.invites.map((i: any) => <tr key={i.id}><td>{i.studentId}</td><td>{i.name}</td><td>{i.email}</td>
            <td><span className={"pill " + (i.state === "sent" ? "good" : i.state === "failed" ? "bad" : "warn")}>{i.state}</span> {i.error}</td>
            <td><button className="sec small" disabled={busy} onClick={() => run("Resend", () => api(`/api/admin/exams/${id}/invites`, { json: { studentId: i.studentId } }))}>Resend</button></td></tr>)}
        </tbody></table>
      </div>
      <div className="card"><div className="row" style={{ justifyContent: "space-between" }}><h2>Results</h2>
        <a className="btn" href={`/api/admin/exams/${id}/report`}>Download PDF (ID, name, email, marks)</a>
        <button disabled={busy} onClick={() => run("Grade all ungraded", () => api(`/api/admin/exams/${id}/grade`, { json: {} }))}>Grade all ungraded</button></div>
        <table><thead><tr><th>ID</th><th>Name</th><th>Status</th><th>Score</th><th>Violations</th><th /></tr></thead><tbody>
          {results.map((a) => <tr key={a.id}><td>{a.studentId}</td><td>{a.name}</td>
            <td><span className={"pill " + (a.status === "disqualified" ? "bad" : a.status === "graded" ? "good" : "")}>{a.status}</span></td>
            <td>{a.score ?? "—"} / {e.totalMarks}</td><td>{a.strikes > 0 ? <span className="pill warn">{a.strikes}</span> : 0}</td>
            <td><button className="small" onClick={() => setView(a.id)}>Review</button></td></tr>)}
        </tbody></table>
      </div>
    </>
  );
}

function AttemptView({ id, back, total }: { id: string; back: () => void; total: number }) {
  const [a, setA] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [snaps, setSnaps] = useState<any[]>([]);
  const load = useCallback(async () => { const r = await api(`/api/admin/attempts/${id}`); if (r.ok) setA(r.attempt); const g = await api(`/api/admin/attempts/${id}/snapshots`); if (g.ok) setSnaps(g.snapshots); }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!a) return null;
  const act = async (action: string, extra: object = {}) => { const r = await api(`/api/admin/attempts/${id}`, { json: { action, ...extra } }); setMsg(r.ok ? JSON.stringify(r.result ?? "done") : r.error); load(); };
  return (
    <>
      <div className="card">
        <div className="row"><button className="sec small" onClick={back}>← Back</button><h2 className="grow" style={{ margin: 0 }}>{a.name} ({a.studentId})</h2><span className="pill">{a.status}</span></div>
        <p>Score: <b>{a.score ?? "—"}</b> / {total} · Violations: {a.strikes}</p>
        {a.feedback && <p className="muted">{a.feedback}</p>}
        <div className="row">
          <button className="sec small" onClick={() => act("regrade")}>Re-grade with AI</button>
          <button className="sec small" onClick={() => { const s = prompt("New total score:"); if (s !== null) act("override", { score: Number(s) }); }}>Override score</button>
          {a.status !== "disqualified" ? <button className="danger small" onClick={() => act("disqualify")}>Disqualify</button> : <button className="sec small" onClick={() => act("reinstate")}>Reinstate</button>}
          <button className="sec small" onClick={() => confirm("Wipe answers and allow a retake of the same paper?") && act("reset")}>Allow retake</button>
        </div>
        {msg && <div className="muted">{msg}</div>}
      </div>
      <div className="card"><h2>Answers</h2>
        {a.questions.map((q: any, i: number) => { const g = a.grades?.find((x: any) => x.id === q.id); return (
          <div key={q.id} style={{ marginBottom: 16 }}>
            <b>Q{i + 1} [{q.marks}]</b> {q.text}
            <div style={{ background: "#f4f6fb", padding: 8, borderRadius: 8, margin: "6px 0", whiteSpace: "pre-wrap" }}>{a.answers[q.id] || <i className="muted">no answer</i>}</div>
            <div className="muted">Key: {q.answerKey}</div>
            {g && <div><b>{g.marks}/{g.max}</b> — {g.comment}</div>}
          </div>); })}
      </div>
      {snaps.length > 0 && (
        <div className="card"><h2>Webcam photos ({snaps.length})</h2>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {snaps.map((sn) => (
              <a key={sn.id} href={`/api/admin/snapshots/${sn.id}`} target="_blank" rel="noreferrer" title={new Date(sn.createdAt).toLocaleTimeString()}>
                <img loading="lazy" src={`/api/admin/snapshots/${sn.id}`} alt="" width={120} height={90} style={{ borderRadius: 6, border: "1px solid #c9d0e0", objectFit: "cover" }} />
                <div className="muted" style={{ fontSize: ".75rem" }}>{new Date(sn.createdAt).toLocaleTimeString()}</div>
              </a>
            ))}
          </div>
        </div>
      )}
      <div className="card"><h2>Proctoring timeline</h2>
        <table><thead><tr><th>Time</th><th>Event</th><th>Detail</th><th /></tr></thead><tbody>
          {a.events.map((ev: any) => <tr key={ev.id}><td>{new Date(ev.createdAt).toLocaleTimeString()}</td><td>{ev.type}</td><td>{ev.detail}</td><td>{ev.strike && <span className="pill bad">strike</span>}</td></tr>)}
        </tbody></table>
      </div>
    </>
  );
}

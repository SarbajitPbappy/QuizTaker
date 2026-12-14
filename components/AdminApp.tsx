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

type Me = { id: string; email: string; name: string; role: "super" | "teacher"; mustChange: boolean };

export default function AdminApp({ admin, prefill }: { admin: Me | null; prefill?: { email: string; code: string } | null }) {
  const [me, setMe] = useState<Me | null>(admin);
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"login" | "redeem" | "forgot">(prefill?.code ? "redeem" : "login");
  const [linkHandled, setLinkHandled] = useState(false); // an emailed link is handled once, even if another admin is signed in here
  const [tab, setTab] = useState<"exams" | "students" | "teachers" | "settings" | "audit" | "account">("exams");

  const showAuth = !me || (!!prefill?.code && !linkHandled);
  if (showAuth) return (
    <div className="wrap" style={{ maxWidth: 440 }}>
      {me && <div className="card" style={{ background: "#fff3bf" }}>You are signed in here as <b>{me.name}</b> ({me.email}). Accepting this link signs you in as the invited person instead. <button className="sec small" onClick={() => { window.history.replaceState(null, "", "/admin"); setLinkHandled(true); }}>Cancel and stay signed in</button></div>}
      {mode === "login" && (
        <form className="card" onSubmit={async (e) => { e.preventDefault(); setErr(""); const r = await api("/api/admin/login", { json: { email, password: pw } }); r.ok ? setMe(r.admin) : setErr(r.error); }}>
          <h1>Admin login</h1>
          <label htmlFor="ae">Email</label>
          <input id="ae" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus autoComplete="username" required />
          <label htmlFor="ap">Password</label>
          <input id="ap" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="current-password" required />
          {err && <div className="err">{err}</div>}
          <div className="row" style={{ marginTop: 12 }}><button>Log in</button>
            <button type="button" className="sec small" onClick={() => { setErr(""); setMode("forgot"); }}>Forgot password?</button>
            <button type="button" className="sec small" onClick={() => { setErr(""); setMode("redeem"); }}>I have an invitation code</button></div>
        </form>
      )}
      {mode === "forgot" && <ForgotForm email={email} back={() => setMode("login")} haveCode={(em) => { setEmail(em); setMode("redeem"); }} />}
      {mode === "redeem" && <RedeemForm prefill={prefill ?? { email, code: "" }} back={() => (me ? setLinkHandled(true) : setMode("login"))} done={(a) => { setMe(a); setLinkHandled(true); }} />}
    </div>
  );
  if (!me) return null;
  if (me.mustChange) return (
    <div className="wrap" style={{ maxWidth: 480 }}>
      <div className="card"><h1>Set a new password</h1><p className="muted">You are using a temporary password. Choose your own before continuing.</p>
        <ChangePassword onDone={() => setMe({ ...me, mustChange: false })} /></div>
    </div>
  );
  const isSuper = me.role === "super";
  const tabs = ["exams", "students", ...(isSuper ? ["teachers", "settings", "audit"] : []), "account"] as const;
  return (
    <div className="wrap">
      <div className="row" style={{ justifyContent: "space-between" }}>
        <h1>QuizTaker admin</h1>
        <div className="row"><span className="muted">{me.name} · {isSuper ? "super admin" : "teacher"}</span>
          <button className="sec small" onClick={async () => { await api("/api/admin/logout", { json: {} }); setMe(null); setPw(""); }}>Log out</button></div>
      </div>
      <div className="tabs">
        {tabs.map((t) => <button key={t} className={tab === t ? "on" : ""} onClick={() => setTab(t as typeof tab)}>{t[0].toUpperCase() + t.slice(1)}</button>)}
      </div>
      {tab === "settings" && isSuper && <Settings />}
      {tab === "students" && <Students isSuper={isSuper} />}
      {tab === "exams" && <Exams isSuper={isSuper} />}
      {tab === "teachers" && isSuper && <Teachers meId={me.id} />}
      {tab === "audit" && isSuper && <Audit />}
      {tab === "account" && <><div className="card"><h2>Change password</h2><ChangePassword /></div>{me.role === "teacher" && <MailboxCard />}</>}
    </div>
  );
}

function ChangePassword({ onDone }: { onDone?: () => void }) {
  const [cur, setCur] = useState(""); const [next, setNext] = useState(""); const [msg, setMsg] = useState(""); const [good, setGood] = useState(false);
  return (
    <form onSubmit={async (e) => { e.preventDefault(); const r = await api("/api/admin/password", { json: { current: cur, next } }); setGood(!!r.ok); setMsg(r.ok ? "Password changed. Other sessions were signed out." : r.error); if (r.ok) { setCur(""); setNext(""); onDone?.(); } }}>
      <label>Current password</label><input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" required />
      <label>New password (10+ characters, letters and numbers)</label><input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" required />
      {msg && <div className={good ? "okmsg" : "err"}>{msg}</div>}
      <div style={{ marginTop: 12 }}><button>Change password</button></div>
    </form>
  );
}

function Teachers({ meId }: { meId: string }) {
  const [list, setList] = useState<any[]>([]); const [msg, setMsg] = useState(""); const [good, setGood] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await api("/api/admin/admins"); if (r.ok) setList(r.admins); }, []);
  useEffect(() => { load(); }, [load]);
  const report = (r: any, okText: string) => {
    if (!r.ok) { setGood(""); setMsg(r.error); return; }
    if (r.emailed === false) { setGood(""); setMsg(`The account was saved but the email could not be sent (${r.emailError ?? "unknown error"}). Check the mail settings, then use "Resend invitation".`); return; }
    setMsg(""); setGood(okText + (r.devMode ? " (mail is not configured on this server: the code was only written to the server log)" : ""));
  };
  async function add(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); setBusy(true);
    const r = await api("/api/admin/admins", { json: { email: f.get("email"), name: f.get("name"), role: f.get("role") } });
    setBusy(false); report(r, `Invitation emailed to ${f.get("email")}. They open the link, choose their own password, and are in. The code works once and expires in 48 hours.`);
    if (r.ok) { form.reset(); load(); }
  }
  async function remove(a: any) {
    const typed = prompt(`Delete the teacher account ${a.name}?\n\nThis cannot be undone. A teacher who still has exams or students cannot be deleted until you move those to another teacher.\n\nType their email (${a.email}) to confirm:`);
    if (typed === null) return;
    const r = await api(`/api/admin/admins/${a.id}`, { method: "DELETE", json: { confirm: typed } });
    if (r.ok) { setMsg(""); setGood(`${a.name} was deleted.`); } else { setGood(""); setMsg(r.error); }
    load();
  }
  async function patch(id: string, body: object, okText: string) { const r = await api(`/api/admin/admins/${id}`, { method: "PATCH", json: body }); report(r, okText); load(); }
  return (
    <>
      <div className="card"><h2>Teachers and admins</h2>
        <p className="muted">A new account is created by <b>email invitation</b>: they receive a one-time code and choose their own password, so nobody else ever knows it. Teachers create and run their own exams and see only those. Super admins supervise everything (accounts, settings, every exam and result) but do not run exams themselves.</p>
        <table><thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Exams</th><th>Last login</th><th>Status</th><th /></tr></thead><tbody>
          {list.map((a) => <tr key={a.id}><td>{a.name}</td><td>{a.email}</td><td>{a.role}</td><td>{a._count.exams}</td><td>{a.lastLoginAt ? new Date(a.lastLoginAt).toLocaleString() : "never"}</td>
            <td>{!a.active ? <span className="pill bad">disabled</span> : !a.acceptedAt ? <span className="pill warn">invited, not accepted</span> : <span className="pill good">active</span>}</td>
            <td>{a.id !== meId && <>
              <button className="sec small" onClick={() => patch(a.id, { active: !a.active }, a.active ? "Account disabled." : "Account enabled.")}>{a.active ? "Disable" : "Enable"}</button>{" "}
              {a.active && (a.acceptedAt
                ? <button className="sec small" onClick={() => confirm(`Email a password-reset code to ${a.email}? Their current password stops working until they use it.`) && patch(a.id, { sendCode: true }, `Reset code emailed to ${a.email}.`)}>Send password reset</button>
                : <button className="sec small" onClick={() => patch(a.id, { sendCode: true }, `New invitation emailed to ${a.email}.`)}>Resend invitation</button>)}{" "}
              <button className="sec small" onClick={() => patch(a.id, { role: a.role === "super" ? "teacher" : "super" }, "Role changed.")}>Make {a.role === "super" ? "teacher" : "super admin"}</button>
              {a.role === "teacher" && <>{" "}<button className="danger small" onClick={() => remove(a)}>Delete</button></>}</>}</td></tr>)}
        </tbody></table>
        {good && <div className="okmsg" style={{ marginTop: 10 }}>{good}</div>}
        {msg && <div className="err">{msg}</div>}
      </div>
      <form className="card" onSubmit={add}><h2>Invite a teacher</h2>
        <div className="row"><input className="grow" name="name" placeholder="Full name" required /><input className="grow" name="email" type="email" placeholder="Their email" required />
          <select name="role" style={{ width: 160 }}><option value="teacher">Teacher</option><option value="super">Super admin</option></select><button disabled={busy}>{busy ? "Sending…" : "Send invitation"}</button></div>
      </form>
    </>
  );
}

function Audit() {
  const [logs, setLogs] = useState<any[]>([]); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  useEffect(() => { api(`/api/admin/audit?page=${page}`).then((r) => { if (r.ok) { setLogs(r.logs); setTotal(r.total); } }); }, [page]);
  return (
    <div className="card"><h2>Audit log ({total})</h2>
      <table><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Target</th><th>Detail</th></tr></thead><tbody>
        {logs.map((l) => <tr key={l.id}><td>{new Date(l.createdAt).toLocaleString()}</td><td>{l.adminEmail}</td><td>{l.action}</td><td>{l.target}</td><td className="muted">{l.detail}</td></tr>)}
      </tbody></table>
      <div className="row" style={{ marginTop: 10 }}><button className="sec small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span className="muted">Page {page}</span><button className="sec small" disabled={page * 50 >= total} onClick={() => setPage(page + 1)}>Next</button></div>
    </div>
  );
}

function Settings() {
  const [s, setS] = useState<any>(null);
  const [smtp, setSmtp] = useState(false);
  const [logs, setLogs] = useState<any[]>([]);
  const [warn, setWarn] = useState<any[]>([]);
  const [dbBytes, setDb] = useState(0);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => { const r = await api("/api/admin/settings"); if (r.ok) { setS(r.settings); setSmtp(r.smtpConfigured); setLogs(r.logs); setWarn(r.warnings ?? []); setDb(r.dbBytes ?? 0); } }, []);
  useEffect(() => { load(); }, [load]);
  if (!s) return null;
  const save = async (patch: object) => { const r = await api("/api/admin/settings", { method: "PUT", json: patch }); setMsg(r.ok ? "Saved" : r.error); load(); };
  return (
    <>
      {warn.length > 0 && <div className="card" style={{ background: "#fff3bf" }}><h2>Server configuration</h2><ul style={{ margin: 0 }}>{warn.map((w, i) => <li key={i} style={{ color: w.level === "error" ? "#c92a2a" : undefined }}>{w.text}</li>)}</ul></div>}
      {typeof window !== "undefined" && s.appUrl.replace(/\/+$/, "") !== window.location.origin && (
        <div className="card" style={{ background: "#ffe3e3" }}><b>The saved public site address is {s.appUrl}, but you are on {window.location.origin}.</b>
          <div className="muted">Links in student emails (exam links) and password-reset emails use the saved address. If it is wrong, those links will not work.</div>
          <div style={{ marginTop: 8 }}><button onClick={() => save({ appUrl: window.location.origin })}>Use {window.location.origin}</button></div></div>
      )}
      <div className="card"><h2>Database size</h2><p><b>{mb(dbBytes)}</b> used. Free plans are about 500 MB. To keep the database healthy, teachers download each exam's PDF report and then use <b>Free space</b> on the exam page (or the server removes photos automatically a few days after the export). Teachers can also delete whole exams or students at any time.</p></div>
      <div className="card">
        <h2>Email</h2>
        <label className="opt"><input type="checkbox" checked={s.emailEnabled} onChange={(e) => save({ emailEnabled: e.target.checked })} />
          <span><b>Email enabled</b> — sends exam links to students who have an email, and students must register an email (university or personal) on first login and receive an emailed PIN at every login. When off, everyone logs in with ID only.</span></label>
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

function useSections() {
  const [sections, setSections] = useState<any[]>([]); const [unassigned, setUnassigned] = useState(0);
  const reload = useCallback(async () => { const r = await api("/api/admin/sections"); if (r.ok) { setSections(r.sections); setUnassigned(r.unassigned ?? 0); } }, []);
  useEffect(() => { reload(); }, [reload]);
  return { sections, unassigned, reload };
}

const NONE = "__none__";

function Students({ isSuper }: { isSuper: boolean }) {
  const { sections, unassigned, reload: reloadSections } = useSections();
  const [view, setView] = useState<{ adminId?: string; section?: string; teacher?: string; unassigned?: boolean } | null>(null); // super: which section is open
  const [filter, setFilter] = useState<string>("");                                                                            // teacher: section filter ("" = all)
  const [list, setList] = useState<any[]>([]); const [msg, setMsg] = useState("");
  const [q, setQ] = useState(""); const [page, setPage] = useState(1); const [total, setTotal] = useState(0);
  const [moving, setMoving] = useState<{ fromAdminId: string; fromSection: string | null; label: string } | null>(null);
  const [teacherFilter, setTeacherFilter] = useState("");
  const teacherOptions = [...new Map(sections.map((x) => [x.adminId, x.teacher])).entries()];
  const shownSections = teacherFilter ? sections.filter((x) => x.adminId === teacherFilter) : sections;

  const ownSections = [...new Set(sections.map((s) => s.section).filter(Boolean))] as string[];
  const load = useCallback(async () => {
    const p = new URLSearchParams({ q, page: String(page) });
    if (isSuper) {
      if (view?.unassigned) p.set("unassigned", "1");
      else if (view?.adminId) { p.set("adminId", view.adminId); p.set("section", view.section ?? NONE); }
      else if (!q) { setList([]); setTotal(0); return; } // super admins never get one giant list: pick a section or search
    } else if (filter) p.set("section", filter);
    const r = await api(`/api/admin/students?${p}`); if (r.ok) { setList(r.students); setTotal(r.total); }
  }, [q, page, view, filter, isSuper]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load]);
  const refresh = () => { load(); reloadSections(); };

  const [file, setFile] = useState<File | null>(null); const [uploading, setUploading] = useState(false);
  async function upload(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = new FormData(e.currentTarget); const section = String(f.get("section") ?? "");
    if (!file) return setMsg("Choose a file first");
    setUploading(true); setMsg("Uploading…");
    const fd = new FormData(); fd.append("file", file); fd.append("section", section);
    const r = await api("/api/admin/students/upload", { form: fd });
    setUploading(false);
    setMsg(r.ok ? `Done: ${r.created} new, ${r.updated} already existed, all placed in section "${r.section}". ${r.errors?.join("; ") ?? ""}` : r.error);
    if (r.ok) { setFile(null); (document.getElementById("rosterFile") as HTMLInputElement).value = ""; refresh(); }
  }
  async function addOne(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); const form = e.currentTarget; const f = new FormData(form);
    const r = await api("/api/admin/students", { json: { studentId: f.get("studentId"), name: f.get("name"), email: f.get("email"), section: f.get("section") } });
    setMsg(r.ok ? "Student added" : r.error); if (r.ok) { form.reset(); refresh(); }
  }
  async function setEmail(s: any) {
    const email = prompt(`Email for ${s.name} (empty to remove):`, s.email ?? ""); if (email === null) return;
    const r = await api(`/api/admin/students/${s.id}`, { method: "PATCH", json: { email } }); setMsg(r.ok ? "Updated" : r.error); load();
  }
  async function setSection(s: any) {
    const section = prompt(`Section for ${s.name}:`, s.section ?? ""); if (section === null) return;
    const r = await api(`/api/admin/students/${s.id}`, { method: "PATCH", json: { section } }); setMsg(r.ok ? "Section changed" : r.error); refresh();
  }
  async function remove(s: any) {
    if (isSuper) {
      const typed = prompt(`Delete ${s.name} everywhere, with all their attempts, results and photos?\n\nThis cannot be undone. Type their student ID (${s.studentId}) to confirm:`);
      if (typed === null) return;
      const r = await api(`/api/admin/students/${s.id}`, { method: "DELETE", json: { confirm: typed } }); setMsg(r.ok ? `${s.name} was deleted.` : r.error); refresh();
      return;
    }
    if (!confirm("Remove this student from your list and your exams? (Their past results are kept.)")) return;
    await api(`/api/admin/students/${s.id}`, { method: "DELETE" }); refresh();
  }
  async function deleteSection(adminId: string | undefined, section: string | null, teacher?: string) {
    const label = section ?? "(no section)";
    const typed = prompt(`Delete section ${label}${teacher ? ` of ${teacher}` : ""}?\n\nIts students are taken off the list. The students and their results are NOT deleted. It is refused while the section still has exams.\n\nType the section name (${label}) to confirm:`);
    if (typed === null) return;
    const r = await api("/api/admin/sections", { method: "DELETE", json: { adminId, section: section ?? "__none__", confirm: typed } });
    setMsg(r.ok ? `Section ${label} deleted: ${r.removed} student(s) taken off the list.` : r.error);
    if (r.ok) { setFilter(""); setView(null); }
    refresh();
  }
  const pager = (
    <div className="row" style={{ marginTop: 10 }}><button className="sec small" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button><span className="muted">Page {page} of {Math.max(1, Math.ceil(total / 50))}</span><button className="sec small" disabled={page * 50 >= total} onClick={() => setPage(page + 1)}>Next</button></div>
  );
  const rows = (showWhere: boolean) => (
    <table><thead><tr><th>ID</th><th>Name</th><th>Email</th>{showWhere && <th>Teacher</th>}<th>Section</th><th /></tr></thead><tbody>
      {list.map((s) => <tr key={s.id + (s.adminId ?? "")}><td>{s.studentId}</td><td>{s.name}</td><td>{s.email ?? <span className="muted">—</span>}{s.personalEmail && <span className="pill warn" style={{ marginLeft: 6 }}>personal</span>}</td>{showWhere && <td>{s.teacher ?? "—"}</td>}<td>{s.section ?? <span className="muted">—</span>}</td>
        <td><button className="sec small" onClick={() => setEmail(s)}>Edit email</button>{" "}
          {!isSuper && <button className="sec small" onClick={() => setSection(s)}>Change section</button>}{" "}
          <button className="danger small" onClick={() => remove(s)}>{isSuper ? "Delete" : "Remove"}</button></td></tr>)}
    </tbody></table>
  );

  // ---------------- super admin: sections first ----------------
  if (isSuper) {
    return (
      <>
        <div className="card">
          {!view ? (
            <>
              <h2>Sections</h2>
              <p className="muted">Open one section at a time. Teachers upload their own class lists into sections; you supervise them here. Use <b>Move</b> to hand a section (and optionally its exams) to another teacher.</p>
              <div className="row" style={{ margin: "8px 0" }}>
                <select value={teacherFilter} onChange={(e) => setTeacherFilter(e.target.value)} style={{ width: 260 }}><option value="">All teachers ({teacherOptions.length})</option>{teacherOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
                <span className="muted">{shownSections.length} section{shownSections.length === 1 ? "" : "s"}</span>
              </div>
              <table><thead><tr><th>Teacher</th><th>Section</th><th>Students</th><th>Exams</th><th /></tr></thead><tbody>
                {shownSections.map((s) => <tr key={s.adminId + (s.section ?? "")}><td>{s.teacher}{s.teacherRole === "super" && <span className="pill warn" style={{ marginLeft: 6 }}>super admin's own list</span>}</td><td>{s.section ?? <span className="muted">(no section)</span>}</td><td>{s.students}</td><td>{s.exams}</td>
                  <td><button className="small" onClick={() => { setPage(1); setView({ adminId: s.adminId, section: s.section ?? NONE, teacher: s.teacher }); }}>Open</button>{" "}
                    <button className="sec small" onClick={() => setMoving({ fromAdminId: s.adminId, fromSection: s.section, label: `${s.teacher} · ${s.section ?? "(no section)"}` })}>Move…</button>{" "}
                    <button className="danger small" onClick={() => deleteSection(s.adminId, s.section, s.teacher)}>Delete…</button></td></tr>)}
                {unassigned > 0 && !teacherFilter && <tr><td><i>No teacher</i></td><td className="muted">(on nobody's list)</td><td>{unassigned}</td><td>—</td>
                  <td><button className="small" onClick={() => { setPage(1); setView({ unassigned: true, teacher: "No teacher" }); }}>Open</button>{" "}
                    <button className="sec small" onClick={() => setMoving({ fromAdminId: "unassigned", fromSection: null, label: "students on nobody's list" })}>Assign…</button></td></tr>}
                {sections.length === 0 && unassigned === 0 && <tr><td colSpan={5} className="muted">No students yet. Invite a teacher; they upload their class lists into sections.</td></tr>}
              </tbody></table>
              <label>Find a student anywhere (ID, name or email)</label>
              <input placeholder="Type to search all sections" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
            </>
          ) : (
            <>
              <div className="row"><button className="sec small" onClick={() => { setView(null); setQ(""); setPage(1); }}>← All sections</button>
                <h2 className="grow" style={{ margin: 0 }}>{view.teacher}{view.unassigned ? "" : ` · ${view.section === NONE ? "(no section)" : view.section}`} ({total})</h2></div>
              <input placeholder="Search in this section" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} style={{ margin: "10px 0" }} />
            </>
          )}
          {msg && <div className="muted" style={{ margin: "8px 0" }}>{msg}</div>}
          {(view || q) && <>{rows(!view)}{pager}</>}
        </div>
        {moving && <MovePanel from={moving} close={() => setMoving(null)} done={(m) => { setMsg(m); setMoving(null); setView(null); reloadSections(); }} />}
      </>
    );
  }

  // ---------------- teacher ----------------
  return (
    <div className="card">
      <h2>Your students ({total})</h2>
      <p className="muted">Put every class in a <b>section</b> (for example <code>67 B</code>). Upload the teacher-portal student-list <b>PDF</b>, or a CSV/XLSX with columns <code>id, name, email</code> (email optional: university or personal). Students without an email register it themselves at first login.</p>
      <datalist id="mySections">{ownSections.map((s) => <option key={s} value={s} />)}</datalist>
      <form className="row" onSubmit={upload}>
        <input id="rosterFile" className="grow" type="file" accept=".pdf,.csv,.xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <input name="section" list="mySections" placeholder="Section, e.g. 67 B" required style={{ width: 180 }} />
        <button disabled={!file || uploading}>{uploading ? "Uploading…" : "Upload list"}</button>
      </form>
      <form className="row" onSubmit={addOne} style={{ margin: "12px 0" }}>
        <input className="grow" name="studentId" placeholder="Student ID" required />
        <input className="grow" name="name" placeholder="Name" required />
        <input className="grow" name="email" type="email" placeholder="Email (optional)" />
        <input name="section" list="mySections" placeholder="Section" required style={{ width: 130 }} />
        <button>Add student</button>
      </form>
      {msg && <div className="muted" style={{ margin: "8px 0" }}>{msg}</div>}
      <div className="row" style={{ margin: "8px 0" }}>
        <select value={filter} onChange={(e) => { setFilter(e.target.value); setPage(1); }} style={{ width: 220 }}>
          <option value="">All my sections</option>
          {sections.map((s) => <option key={s.section ?? NONE} value={s.section ?? NONE}>{s.section ?? "(no section)"} ({s.students})</option>)}
        </select>
        {filter && <button className="danger small" onClick={() => deleteSection(undefined, filter === NONE ? null : filter)}>Delete this section…</button>}
        <input className="grow" placeholder="Search by ID, name or email" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
      </div>
      {rows(false)}{pager}
    </div>
  );
}

/** Super admin: move a section (or the unassigned students) to a teacher. Nothing is deleted. */
function MovePanel({ from, close, done }: { from: { fromAdminId: string; fromSection: string | null; label: string }; close: () => void; done: (msg: string) => void }) {
  const [teachers, setTeachers] = useState<any[]>([]); const [to, setTo] = useState(""); const [section, setSection] = useState(from.fromSection ?? ""); const [exams, setExams] = useState(true); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  useEffect(() => { api("/api/admin/admins").then((r) => r.ok && setTeachers(r.admins.filter((a: any) => a.role === "teacher" && a.active))); }, []);
  return (
    <div className="card" style={{ borderColor: "#3b5bdb", borderWidth: 2 }}>
      <h2>Move: {from.label}</h2>
      <p className="muted">The students go on the chosen teacher's list in the chosen section. Results, attempts and photos are untouched.</p>
      <div className="row">
        <select className="grow" value={to} onChange={(e) => setTo(e.target.value)}><option value="">Choose the receiving teacher…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.email})</option>)}</select>
        <input className="grow" placeholder="Section name there, e.g. 67 B" value={section} onChange={(e) => setSection(e.target.value)} />
      </div>
      {from.fromAdminId !== "unassigned" && <label className="opt"><input type="checkbox" checked={exams} onChange={(e) => setExams(e.target.checked)} />Also hand over this section's exams to that teacher</label>}
      {teachers.length === 0 && <div className="err">There is no active teacher yet. Invite one in the Teachers tab first.</div>}
      {err && <div className="err">{err}</div>}
      <div className="row" style={{ marginTop: 10 }}>
        <button disabled={!to || !section.trim() || busy} onClick={async () => { setBusy(true); const r = await api("/api/admin/sections/reassign", { json: { fromAdminId: from.fromAdminId, fromSection: from.fromSection, toAdminId: to, toSection: section, moveExams: exams } }); setBusy(false); r.ok ? done(`Moved ${r.students} students${r.examsMoved ? ` and ${r.examsMoved} exam(s)` : ""}.`) : setErr(r.error); }}>{busy ? "Moving…" : "Move"}</button>
        <button className="sec" onClick={close}>Cancel</button>
      </div>
    </div>
  );
}

function Exams({ isSuper }: { isSuper: boolean }) {
  const { sections } = useSections();
  const [secFilter, setSecFilter] = useState("");
  const [list, setList] = useState<any[]>([]);
  const [sel, setSel] = useState<string | null>(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await api(`/api/admin/exams${secFilter ? `?section=${encodeURIComponent(secFilter)}` : ""}`); if (r.ok) setList(r.exams); }, [secFilter]);
  useEffect(() => { load(); }, [load]);
  const sectionNames = [...new Set(sections.map((x) => x.section).filter(Boolean))] as string[];
  // only sections that actually have students can be used for a new exam (the server enforces the same rule)
  const createSections = [...new Set(sections.filter((x) => x.section && x.students > 0).map((x) => x.section))] as string[];
  if (sel) return <ExamDetail id={sel} isSuper={isSuper} back={() => { setSel(null); load(); }} />;
  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg("Extracting sources…");
    const fd = new FormData(e.currentTarget);
    for (const k of ["opensAt", "closesAt"]) fd.set(k, toIso(String(fd.get(k) ?? "")));
    fd.set("autoDisqualify", String(fd.get("autoDisqualify") === "on"));
    fd.set("requireCamera", String(fd.get("requireCamera") === "on"));
    fd.set("allowGallery", String(fd.get("allowGallery") === "on"));
    const r = await api("/api/admin/exams", { form: fd });
    setBusy(false);
    if (r.ok) { setMsg(`Created. Source text: ${r.chars} chars${r.truncated ? " (truncated)" : ""}.`); (e.target as HTMLFormElement).reset(); load(); } else setMsg(r.error);
  }
  return (
    <>
      <div className="card"><div className="row" style={{ justifyContent: "space-between" }}><h2>{isSuper ? "All exams" : "Your exams"}</h2>
          <select value={secFilter} onChange={(e) => setSecFilter(e.target.value)} style={{ width: 220 }}><option value="">All sections</option>{sectionNames.map((n) => <option key={n} value={n}>{n}</option>)}<option value="__none__">(no section)</option></select></div>
        <table><thead><tr><th>Title</th><th>Section</th>{isSuper && <th>Owner</th>}<th>Status</th><th>Schedule</th><th>Time</th><th>Marks</th><th>Enrolled</th><th>Attempts</th><th /></tr></thead><tbody>
          {list.map((x) => <tr key={x.id}><td>{x.title}</td><td>{x.section ?? <span className="muted">—</span>}</td>{isSuper && <td className="muted">{x.owner?.name ?? "—"}</td>}<td><span className={"pill " + (x.status === "published" ? "good" : "")}>{x.status}</span></td><td className="muted"><Window opensAt={x.opensAt} closesAt={x.closesAt} /></td><td>{x.durationMin}m</td><td>{x.totalMarks}</td><td>{x._count.enrollments}</td><td>{x._count.attempts}</td><td><button className="small" onClick={() => setSel(x.id)}>Manage</button></td></tr>)}
        </tbody></table>
      </div>
      {isSuper ? <div className="card muted">Super admins supervise: teachers create and run exams. To run an exam yourself, invite a teacher account (Teachers tab). An existing exam can be handed to a teacher from its page ("Transfer to teacher").</div> : (
      <form className="card" onSubmit={create}>
        <h2>Create exam</h2>
        <label>Title</label><input name="title" required />
        <label>Section (which of your classes this exam is for)</label>
        {createSections.length ? <select name="section" required defaultValue=""><option value="" disabled>Choose a section…</option>{createSections.map((n) => <option key={n} value={n}>{n}</option>)}</select> : <div className="err">You have no sections yet. Upload your class list in the <b>Students</b> tab first (give it a section name), then come back to create the exam.</div>}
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
        <div className="row">
          <div className="grow"><label htmlFor="opensAt">Opens at (optional)</label><input id="opensAt" name="opensAt" type="datetime-local" /></div>
          <div className="grow"><label htmlFor="closesAt">Closes at (optional)</label><input id="closesAt" name="closesAt" type="datetime-local" /></div>
        </div>
        <p className="muted">{SCHEDULE_HELP}</p>
        <label className="opt"><input type="checkbox" name="allowGallery" />Allow gallery upload for handwritten (maths) answers. Leave unticked for the strictest setting: students can only use the live camera, which stops pre-prepared photos.</label>
        <p className="muted">Tip: to get handwritten maths questions, say so in the pattern, e.g. "3 maths questions (type math) worth 5 marks each: students photograph their written solution".</p>
        <label className="opt"><input type="checkbox" name="requireCamera" />Require webcam (optional: students must allow their camera; a photo every 30-50 s is saved for your review. Leave unticked for no camera at all.)</label>
        <label className="opt"><input type="checkbox" name="autoDisqualify" />Auto-disqualify when max violations is reached (otherwise only flagged for review)</label>
        {msg && <div className="muted">{msg}</div>}
        <div style={{ marginTop: 12 }}><button disabled={busy || createSections.length === 0}>Create exam</button></div>
      </form>)}
    </>
  );
}

function ExamDetail({ id, back, isSuper }: { id: string; back: () => void; isSuper: boolean }) {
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
        <div className="row"><button className="sec small" onClick={back}>← Back</button><h2 className="grow" style={{ margin: 0 }}>{e.title}{e.section ? <span className="muted"> · Section {e.section}</span> : null}</h2><span className={"pill " + (e.status === "published" ? "good" : "")}>{e.status}</span></div>
        {d.owner && <p className="muted" style={{ margin: "6px 0" }}>Owner: <b>{d.owner.name}</b> ({d.owner.email})</p>}
        {isSuper && <Transfer id={id} ownerId={e.ownerId} reload={load} />}
        <div className="row" style={{ margin: "8px 0" }}>
          <label className="opt"><input type="checkbox" checked={e.requireCamera} onChange={(ev) => run("Update", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { requireCamera: ev.target.checked } }))} />Require webcam</label>
          <label className="opt"><input type="checkbox" checked={!!e.allowGallery} onChange={(ev) => run("Update", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { allowGallery: ev.target.checked } }))} />Allow gallery upload for handwritten answers</label>
          <label className="opt"><input type="checkbox" checked={e.autoDisqualify} onChange={(ev) => run("Update", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { autoDisqualify: ev.target.checked } }))} />Auto-disqualify at max violations ({e.maxStrikes})</label>
        </div>
        <ScheduleEditor key={`${e.opensAt}|${e.closesAt}`} opensAt={e.opensAt} closesAt={e.closesAt} busy={busy} save={(body) => run("Save schedule", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: body }))} />
        <p className="muted">Exam link (students still must log in): <code>{link}</code></p>
        <div className="row">
          {e.status !== "published" && <button disabled={busy} onClick={() => run("Publish", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { status: "published" } }))}>Publish (and email links)</button>}
          {e.status === "published" && <button className="sec" disabled={busy} onClick={() => run("Close", () => api(`/api/admin/exams/${id}`, { method: "PATCH", json: { status: "closed" } }))}>Close exam</button>}
          <button className="sec" disabled={busy} onClick={() => run("Generate papers", () => api(`/api/admin/exams/${id}/generate`, { method: "POST", json: {} }))}>Generate unique papers for enrolled students</button>
          <button className="danger" disabled={busy} onClick={async () => {
            const typed = prompt(`Delete the exam "${e.title}" with ALL its papers, answers, results and webcam photos?\n\nThis cannot be undone. Type the exam's title to confirm:`);
            if (typed === null) return;
            const r = await api(`/api/admin/exams/${id}`, { method: "DELETE", json: { confirm: typed } });
            if (r.ok) back(); else setMsg(r.error);
          }}>Delete exam</button>
        </div>
        {msg && <div className="muted" style={{ marginTop: 10 }}>{msg}</div>}
      </div>
      <Enrollment id={id} count={d.enrolled} reload={load} isSuper={isSuper} defaultSection={e.section ?? ""} ownerId={e.ownerId} />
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
      <StorageCard id={id} title={e.title} onDeleted={back} />
      <div className="card"><div className="row" style={{ justifyContent: "space-between" }}><h2>Results</h2>
        <a className="btn" href={`/admin/report/${id}`} target="_blank" rel="noreferrer">Full report (papers, photos, reasons)</a>
        <a className="btn" onClick={() => { api(`/api/admin/exams/${id}/storage`, { json: { action: "exported" } }); }} href={`/api/admin/exams/${id}/report`}>Quick PDF (marks only)</a>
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

const SCHEDULE_HELP = "Times are in your device's time zone. Students cannot start before the opening time, and every attempt ends at the closing time even if it was started late. Leave empty for no limit. The exam must still be published.";
// <input type="datetime-local"> holds local wall-clock time without a zone; the server only takes exact instants.
const toIso = (local: string) => (local ? new Date(local).toISOString() : "");
const toLocal = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const shortWhen = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

function Window({ opensAt, closesAt }: { opensAt: string | null; closesAt: string | null }) {
  if (!opensAt && !closesAt) return <>—</>;
  return <>{opensAt && <div>from {shortWhen(opensAt)}</div>}{closesAt && <div>until {shortWhen(closesAt)}{new Date(closesAt).getTime() <= Date.now() && " (ended)"}</div>}</>;
}

/** Set, change or remove the exam's date/time window. Only the fields that were edited are sent. */
function ScheduleEditor({ opensAt, closesAt, busy, save }: { opensAt: string | null; closesAt: string | null; busy: boolean; save: (body: { opensAt?: string | null; closesAt?: string | null }) => void }) {
  const [open, setOpen] = useState(toLocal(opensAt));
  const [close, setClose] = useState(toLocal(closesAt));
  const body = {
    ...(open === toLocal(opensAt) ? {} : { opensAt: toIso(open) || null }),
    ...(close === toLocal(closesAt) ? {} : { closesAt: toIso(close) || null }),
  };
  return (
    <div style={{ margin: "8px 0" }}>
      <div className="row">
        <div className="grow"><label htmlFor="editOpens">Opens at</label><input id="editOpens" type="datetime-local" value={open} onChange={(e) => setOpen(e.target.value)} /></div>
        <div className="grow"><label htmlFor="editCloses">Closes at</label><input id="editCloses" type="datetime-local" value={close} onChange={(e) => setClose(e.target.value)} /></div>
        <button disabled={busy || Object.keys(body).length === 0} onClick={() => save(body)}>Save schedule</button>
      </div>
      <p className="muted">{SCHEDULE_HELP}</p>
    </div>
  );
}

const mb = (n: number) => (n / 1048576).toFixed(1) + " MB";
/** Space used by this exam's photos, with the "download first, then free the space" flow. */
function StorageCard({ id, title, onDeleted }: { id: string; title: string; onDeleted: () => void }) {
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => { const r = await api(`/api/admin/exams/${id}/storage`); if (r.ok) setS(r); }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!s) return null;
  const total = s.webcamBytes + s.answerBytes;
  const can = !!s.reportExportedAt && s.status === "closed";
  return (
    <div className="card"><h2>Storage</h2>
      <p>Webcam photos: <b>{s.webcamPhotos}</b> ({mb(s.webcamBytes)}) · Handwritten answer photos: <b>{s.answerPhotos}</b> ({mb(s.answerBytes)}) · Total <b>{mb(total)}</b></p>
      <p className="muted">{s.reportExportedAt ? `You exported the PDF report on ${new Date(s.reportExportedAt).toLocaleString()}.` : "Download the full report (PDF) first. Freeing space unlocks after that."}{" "}
        {s.status !== "closed" ? "Close the exam to enable freeing space. " : ""}
        {s.autoPurgeDays > 0 && s.reportExportedAt ? `If you do nothing, these photos are removed automatically ${s.autoPurgeDays} days after the export (results, scores and violation logs always stay).` : ""}</p>
      <div className="row">
        <button className="danger" disabled={!can || total === 0} title={can ? "" : "Export the report and close the exam first"} onClick={async () => {
          const typed = prompt(`Free ${mb(total)}: delete all webcam photos and handwritten-answer photos of "${title}"?\n\nResults, scores, answers and violation logs stay. Make sure you saved the PDF. Type the exam's title to confirm:`);
          if (typed === null) return;
          const r = await api(`/api/admin/exams/${id}/storage`, { json: { action: "free", confirm: typed } });
          setMsg(r.ok ? `Deleted ${r.webcam} webcam and ${r.answers} answer photos.` : r.error); load();
        }}>Free space (delete photos)</button>
      </div>
      {msg && <div className="muted">{msg}</div>}
    </div>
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
        {a.status === "disqualified" && (
          <div className="card" style={{ background: "#ffe3e3", borderColor: "#f5b5b5" }}>
            <b>Disqualified.</b> {a.dqReason ?? "No reason recorded."}
            {a.violations.length > 0 && <ul style={{ margin: "6px 0 0" }}>{a.violations.map((v: any, i: number) => <li key={i}>{new Date(v.time).toLocaleTimeString()} — {v.text}</li>)}</ul>}
          </div>
        )}
        <div className="row">
          <button className="sec small" onClick={() => act("regrade")}>Re-grade with AI</button>
          <button className="sec small" onClick={() => { const s = prompt("New total score:"); if (s !== null) act("override", { score: Number(s) }); }}>Override score</button>
          {a.status !== "disqualified" ? <button className="danger small" onClick={() => { const reason = prompt("Reason for disqualifying (shown in the report):"); if (reason !== null) act("disqualify", { reason }); }}>Disqualify</button> : <button className="sec small" onClick={() => act("reinstate")}>Reinstate</button>}
          <button className="sec small" onClick={() => confirm("Wipe answers and allow a retake of the same paper?") && act("reset")}>Allow retake</button>
          {snaps.length > 0 && <button className="danger small" onClick={async () => { if (!confirm(`Delete this student's ${snaps.length} webcam photos? The attempt and result stay.`)) return; const r = await api(`/api/admin/attempts/${id}/snapshots`, { method: "DELETE" }); setMsg(r.ok ? `${r.deleted} photos deleted` : r.error); load(); }}>Delete photos</button>}
          <button className="danger small" onClick={async () => { if (!confirm(`Delete ${a.name}'s whole attempt (answers, result, violations and photos)? This cannot be undone.`)) return; const r = await api(`/api/admin/attempts/${id}`, { method: "DELETE" }); if (r.ok) back(); else setMsg(r.error); }}>Delete attempt</button>
        </div>
        {msg && <div className="muted">{msg}</div>}
      </div>
      <div className="card"><h2>Answers</h2>
        {a.questions.map((q: any, i: number) => { const g = a.grades?.find((x: any) => x.id === q.id); return (
          <div key={q.id} style={{ marginBottom: 16 }}>
            <b>Q{i + 1} [{q.marks}]</b> {q.text}
            <div style={{ background: "#f4f6fb", padding: 8, borderRadius: 8, margin: "6px 0", whiteSpace: "pre-wrap" }}>{a.answers[q.id] || (q.type === "math" && (a.images ?? []).some((im: any) => im.questionId === q.id) ? null : <i className="muted">no answer</i>)}</div>
            {q.type === "math" && (a.images ?? []).filter((im: any) => im.questionId === q.id).length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, margin: "6px 0" }}>
                {(a.images ?? []).filter((im: any) => im.questionId === q.id).map((im: any, n: number) => (
                  <a key={im.id} href={`/api/admin/images/${im.id}`} target="_blank" rel="noreferrer"><img loading="lazy" src={`/api/admin/images/${im.id}`} alt={`page ${n + 1}`} width={160} height={160} style={{ objectFit: "cover", borderRadius: 6, border: "1px solid #c9d0e0" }} /><div className="muted" style={{ fontSize: ".75rem" }}>Page {n + 1}{im.source === "gallery" ? " · from gallery" : ""}</div></a>
                ))}
              </div>
            )}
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

function Enrollment({ id, count, reload, isSuper, defaultSection, ownerId }: { id: string; count: number; reload: () => void; isSuper: boolean; defaultSection: string; ownerId: string | null }) {
  const { sections } = useSections();
  const [pick, setPick] = useState(""); const [uploadSection, setUploadSection] = useState(defaultSection);
  const [msg, setMsg] = useState(""); const [list, setList] = useState<any[] | null>(null); const [file, setFile] = useState<File | null>(null); const [busy, setBusy] = useState(false);
  async function post(body: object | FormData) {
    setBusy(true); setMsg("Working…");
    const r = await api(`/api/admin/exams/${id}/enroll`, body instanceof FormData ? { form: body } : { json: body });
    setBusy(false);
    setMsg(r.ok ? `Done: ${r.enrolledNow} newly enrolled.${r.created !== undefined ? ` (${r.created} new students created, ${r.updated} updated)` : ""}${r.unknown?.length ? ` IDs not on your student list (ignored): ${r.unknown.join(", ")}` : ""}` : r.error);
    if (r.ok) { setList(null); reload(); }
  }
  async function show() { const r = await api(`/api/admin/exams/${id}/enroll`); if (r.ok) setList(r.students); }
  return (
    <div className="card"><h2>Students in this exam ({count})</h2>
      <p className="muted">Only enrolled students can see and take this exam. {count === 0 && <b style={{ color: "#c92a2a" }}>Nobody is enrolled yet.</b>}</p>
      <div className="row">
        <select className="grow" value={pick} onChange={(e) => setPick(e.target.value)}><option value="">Enroll a whole section…</option>{sections.filter((x) => !ownerId || x.adminId === ownerId).map((x) => <option key={(x.adminId ?? "") + (x.section ?? "")} value={x.section ?? "__none__"}>{x.section ?? "(no section)"} ({x.students} students)</option>)}</select>
        <button disabled={!pick || busy} onClick={() => post({ mode: "section", section: pick })}>Enroll this section</button>
        <button className="sec" disabled={busy} onClick={() => confirm("Enroll every student on the exam owner's list?") && post({ mode: "all" })}>Enroll all</button>
      </div>
      {!isSuper && <div className="row" style={{ marginTop: 10 }}>
        <input className="grow" type="file" accept=".pdf,.csv,.xlsx,.xls" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <input list="enrollSections" value={uploadSection} onChange={(e) => setUploadSection(e.target.value)} placeholder="Section for this list" style={{ width: 170 }} /><datalist id="enrollSections">{[...new Set(sections.map((x) => x.section).filter(Boolean))].map((n) => <option key={n as string} value={n as string} />)}</datalist>
        <button disabled={!file || !uploadSection.trim() || busy} onClick={() => { const fd = new FormData(); fd.append("file", file!); fd.append("section", uploadSection); post(fd); }}>Upload class list &amp; enroll</button>
      </div>}
      <div className="row" style={{ marginTop: 10 }}>
        <textarea id={`ids-${id}`} className="grow" style={{ minHeight: 60 }} placeholder="…or paste student IDs (space, comma or new line separated)" />
        <button className="sec" disabled={busy} onClick={() => post({ mode: "ids", text: (document.getElementById(`ids-${id}`) as HTMLTextAreaElement).value })}>Enroll these IDs</button>
      </div>
      {msg && <div className="muted" style={{ marginTop: 8 }}>{msg}</div>}
      <div style={{ marginTop: 8 }}><button className="sec small" onClick={show}>{list ? "Refresh list" : "Show enrolled students"}</button></div>
      {list && <table><thead><tr><th>ID</th><th>Name</th><th>Email</th><th /></tr></thead><tbody>
        {list.map((s) => <tr key={s.studentId}><td>{s.studentId}</td><td>{s.name}</td><td>{s.email ?? "—"}</td>
          <td><button className="sec small" onClick={async () => { await api(`/api/admin/exams/${id}/enroll`, { method: "DELETE", json: { studentId: s.studentId } }); show(); reload(); }}>Remove</button></td></tr>)}
      </tbody></table>}
    </div>
  );
}

function ForgotForm({ email: e0, back, haveCode }: { email: string; back: () => void; haveCode: (email: string) => void }) {
  const [email, setEmail] = useState(e0); const [msg, setMsg] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  return (
    <form className="card" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(""); const r = await api("/api/admin/forgot", { json: { email } }); setBusy(false); r.ok ? setMsg(r.message) : setErr(r.error); }}>
      <h1>Forgot password</h1>
      <p className="muted">Enter your admin email. If it belongs to an account, we email you a one-time code.</p>
      <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoFocus required />
      {err && <div className="err">{err}</div>}
      {msg && <div className="okmsg">{msg}</div>}
      <div className="row" style={{ marginTop: 12 }}><button disabled={busy}>Send code</button>
        {msg && <button type="button" onClick={() => haveCode(email)}>Enter the code</button>}
        <button type="button" className="sec small" onClick={back}>Back</button></div>
    </form>
  );
}

function RedeemForm({ prefill, back, done }: { prefill: { email: string; code: string }; back: () => void; done: (a: Me) => void }) {
  const [email, setEmail] = useState(prefill.email); const [code, setCode] = useState(prefill.code); const [pw, setPw] = useState(""); const [err, setErr] = useState("");
  return (
    <form className="card" onSubmit={async (e) => { e.preventDefault(); setErr(""); const r = await api("/api/admin/accept", { json: { email, code, password: pw } }); if (r.ok) { window.history.replaceState(null, "", "/admin"); done(r.admin); } else setErr(r.error); }}>
      <h1>Choose your password</h1>
      <p className="muted">Enter the one-time code from your email (an invitation or a password reset), then choose a password.</p>
      <label>Email</label><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
      <label>Code from the email</label><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXXX-XXXXX" required autoComplete="one-time-code" style={{ letterSpacing: 2, textTransform: "uppercase" }} />
      <label>New password (10+ characters, letters and numbers)</label><input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" />
      {err && <div className="err">{err}</div>}
      <div className="row" style={{ marginTop: 12 }}><button>Set password and log in</button><button type="button" className="sec small" onClick={back}>Back</button></div>
    </form>
  );
}

/** Super admin: hand an exam to a teacher (e.g. exams that were created before super admins stopped running exams). */
function Transfer({ id, ownerId, reload }: { id: string; ownerId: string | null; reload: () => void }) {
  const [teachers, setTeachers] = useState<any[]>([]); const [to, setTo] = useState(""); const [msg, setMsg] = useState("");
  useEffect(() => { api("/api/admin/admins").then((r) => r.ok && setTeachers(r.admins.filter((a: any) => a.role === "teacher" && a.active && a.id !== ownerId))); }, [ownerId]);
  return (
    <div className="row" style={{ margin: "6px 0" }}>
      <select value={to} onChange={(e) => setTo(e.target.value)} style={{ width: 280 }}><option value="">Transfer to teacher…</option>{teachers.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.email})</option>)}</select>
      <button className="sec small" disabled={!to} onClick={async () => { if (!confirm("Transfer this exam (with all its attempts and results) to the chosen teacher? They will see it; you keep supervising it.")) return; const r = await api(`/api/admin/exams/${id}`, { method: "PATCH", json: { ownerId: to } }); setMsg(r.ok ? "Transferred" : r.error); if (r.ok) { setTo(""); reload(); } }}>Transfer</button>
      {msg && <span className="muted">{msg}</span>}
    </div>
  );
}

/** A teacher connects their own mailbox so student emails (exam links, login PINs) come from their own address. */
function MailboxCard() {
  const [st, setSt] = useState<any>(null); const [pw, setPw] = useState(""); const [msg, setMsg] = useState(""); const [good, setGood] = useState(""); const [busy, setBusy] = useState(false);
  const load = useCallback(async () => { const r = await api("/api/admin/me"); if (r.ok) setSt(r.mail); }, []);
  useEffect(() => { load(); }, [load]);
  if (!st) return null;
  return (
    <div className="card"><h2>Send student emails from my own address</h2>
      <p className="muted">Exam links and login PINs for <b>your</b> students are sent from your own email address. Until you connect it, they are sent from the site's mailbox with your name and your address as Reply-To.</p>
      {!st.smtpAvailable && <div className="err">The site has no mail server configured yet; ask the super admin.</div>}
      {st.connected ? (
        <div className="row"><span className="pill good">Connected{st.verifiedAt ? ` · tested ${new Date(st.verifiedAt).toLocaleString()}` : ""}</span>
          <button className="sec small" onClick={async () => { if (!confirm("Disconnect your mailbox? Student emails will go back to the site's mailbox with your name.")) return; await api("/api/admin/me/mail", { method: "DELETE" }); setGood(""); load(); }}>Disconnect</button></div>
      ) : <div className="muted">Not connected.</div>}
      <form onSubmit={async (e) => { e.preventDefault(); setBusy(true); setMsg(""); setGood(""); const r = await api("/api/admin/me/mail", { method: "PUT", json: { password: pw } }); setBusy(false); if (r.ok) { setGood("Connected. A test email was sent to you."); setPw(""); load(); } else setMsg(r.error); }}>
        <label>{st.connected ? "Replace the saved app password" : "Your mailbox app password"}</label>
        <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="16-letter Google app password" autoComplete="off" required />
        <p className="muted">Google account → Security → 2-Step Verification (turn it on) → App passwords → create one named QuizTaker. It is encrypted when saved and never shown again. A test email is sent to you before it is saved.</p>
        {msg && <div className="err">{msg}</div>}{good && <div className="okmsg">{good}</div>}
        <button disabled={busy || !st.smtpAvailable}>{busy ? "Testing…" : "Save and send a test email to me"}</button>
      </form>
    </div>
  );
}

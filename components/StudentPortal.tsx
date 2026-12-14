"use client";
import { useEffect, useState } from "react";

type ExamRow = { id: string; token: string; title: string; durationMin: number; totalMarks: number; opensAt: string | null; closesAt: string | null; window: "upcoming" | "open" | "ended"; opensInMs: number | null; attemptId: string | null; status: string };

async function api(url: string, body?: object) {
  const r = await fetch(url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  return { status: r.status, ...(await r.json().catch(() => ({ ok: false, error: "Server error" }))) };
}

const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });

export default function StudentPortal({ token }: { token?: string }) {
  const [step, setStep] = useState<"loading" | "id" | "email" | "otp" | "home">("loading");
  const [studentId, setStudentId] = useState("");
  const [code, setCode] = useState("");
  const [email, setEmail] = useState("");
  const [hint, setHint] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [me, setMe] = useState<{ name: string; studentId: string } | null>(null);
  const [exams, setExams] = useState<ExamRow[]>([]);

  async function loadHome() {
    const r = await api("/api/student/exams");
    if (r.ok) { setMe(r.student); setExams(r.exams); setStep("home"); return true; }
    return false;
  }
  useEffect(() => { loadHome().then((ok) => !ok && setStep("id")); }, []);
  // Refresh the list by itself the moment the next exam opens, so nobody has to reload the page.
  useEffect(() => {
    const waits = exams.filter((x) => x.window === "upcoming").map((x) => x.opensInMs!);
    if (step !== "home" || !waits.length) return;
    const t = setTimeout(loadHome, Math.min(Math.min(...waits) + 500, 3_600_000)); // re-check at least hourly
    return () => clearTimeout(t);
  }, [exams, step]);

  async function login(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    const r = await api("/api/student/login", { studentId, ...(token ? { examToken: token } : {}), ...(step === "email" ? { email } : {}) });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    if (r.needEmail) return setStep("email");
    if (r.otpRequired) { setHint(r.emailHint); setStep("otp"); } else await loadHome();
  }
  async function verify(e: React.FormEvent) {
    e.preventDefault(); setErr(""); setBusy(true);
    const r = await api("/api/student/verify", { studentId, code });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    await loadHome();
  }
  async function start(ex: ExamRow) {
    setErr(""); setBusy(true);
    const r = await api(`/api/exam/${ex.id}/start`, {});
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    window.location.href = `/take/${r.attemptId}`;
  }
  async function logout() { await api("/api/student/logout", {}); setStep("id"); setMe(null); setCode(""); }

  if (step === "loading") return <div className="wrap">Loading…</div>;
  return (
    <div className="wrap" style={{ maxWidth: 560 }}>
      <h1>QuizTaker</h1>
      {step === "id" && (
        <form className="card" onSubmit={login}>
          <h2>Log in with your student ID</h2>
          <label htmlFor="sid">Student ID</label>
          <input id="sid" value={studentId} onChange={(e) => setStudentId(e.target.value)} autoFocus autoComplete="off" required />
          {err && <div className="err">{err}</div>}
          <div style={{ marginTop: 14 }}><button disabled={busy}>{busy ? "Please wait…" : "Continue"}</button></div>
        </form>
      )}
      {step === "email" && (
        <form className="card" onSubmit={login}>
          <h2>Register your email</h2>
          <p className="muted">First time here. Enter your university email (<b>@diu.edu.bd</b>). If you do not have one, use your personal email. We will send a temporary PIN to confirm it; the email is then saved for future logins.</p>
          <label htmlFor="em">Email</label>
          <input id="em" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="yourname@diu.edu.bd or personal email" autoFocus required />
          {err && <div className="err">{err}</div>}
          <div className="row" style={{ marginTop: 14 }}>
            <button disabled={busy}>{busy ? "Sending…" : "Send PIN"}</button>
            <button type="button" className="sec" onClick={() => { setStep("id"); setErr(""); }}>Back</button>
          </div>
        </form>
      )}
      {step === "otp" && (
        <form className="card" onSubmit={verify}>
          <h2>Enter the PIN we emailed you</h2>
          <p className="muted">A 6-digit temporary PIN was sent to {hint}. It expires in 10 minutes.</p>
          <input inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} autoFocus placeholder="000000" required />
          {err && <div className="err">{err}</div>}
          <div className="row" style={{ marginTop: 14 }}>
            <button disabled={busy || code.length !== 6}>Verify</button>
            <button type="button" className="sec" onClick={() => { setStep("id"); setErr(""); }}>Back</button>
          </div>
        </form>
      )}
      {step === "home" && me && (
        <>
          <div className="card row"><div className="grow"><b>{me.name}</b><div className="muted">ID: {me.studentId}</div></div><button className="sec small" onClick={logout}>Log out</button></div>
          {err && <div className="err">{err}</div>}
          {exams.length === 0 && <div className="card muted">No exams are available right now.</div>}
          {exams.map((ex) => (
            <div className="card" key={ex.id} style={ex.token === token ? { borderColor: "#3b5bdb", borderWidth: 2 } : undefined}>
              <h2>{ex.title}</h2>
              <div className="muted">{ex.durationMin} minutes · {ex.totalMarks} marks</div>
              {ex.opensAt && <div className="muted">Opens: {when(ex.opensAt)}</div>}
              {ex.closesAt && <div className="muted">Closes: {when(ex.closesAt)}</div>}
              <div style={{ marginTop: 12 }}>
                {["submitted", "graded"].includes(ex.status) ? <span className="pill good">Submitted</span>
                  : ex.status === "disqualified" ? <span className="pill bad">Disqualified</span>
                  : ex.window === "upcoming" ? <span className="pill warn">Not open yet</span>
                  : ex.window === "ended" ? <span className="pill bad">Closed</span>
                  : <button disabled={busy} onClick={() => start(ex)}>{ex.status === "in_progress" ? "Resume exam" : "Start exam"}</button>}
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

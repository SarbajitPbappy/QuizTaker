"use client";
import { useEffect, useMemo, useState } from "react";

const fmt = (d?: string | null) => (d ? new Date(d).toLocaleString() : "—");
const statusLabel: Record<string, string> = { graded: "Graded", submitted: "Submitted (not graded yet)", disqualified: "DISQUALIFIED", in_progress: "Did not finish", generated: "Not started" };

export default function ReportView({ id }: { id: string }) {
  const [photos, setPhotos] = useState("12");
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(0);

  useEffect(() => {
    setData(null); setLoaded(0); setErr("");
    fetch(`/api/admin/exams/${id}/report-data?photos=${photos}`).then((r) => r.json()).then((d) => (d.ok ? setData(d) : setErr(d.error))).catch(() => setErr("Could not load the report"));
  }, [id, photos]);

  const totalImgs = useMemo(() => (data ? data.students.reduce((n: number, s: any) => n + s.photos.length + (s.images?.length ?? 0), 0) : 0), [data]);
  if (err) return <div className="wrap"><div className="card err">{err}</div></div>;
  if (!data) return <div className="wrap">Loading report…</div>;

  const st: any[] = data.students;
  const dq = st.filter((s) => s.status === "disqualified").length;
  const graded = st.filter((s) => s.score != null);
  const avg = graded.length ? (graded.reduce((a, s) => a + s.score, 0) / graded.length).toFixed(2) : "—";
  const ready = loaded >= totalImgs;

  return (
    <div className="report">
      <div className="noprint card row" style={{ position: "sticky", top: 0, zIndex: 5 }}>
        <div className="grow"><b>Report preview</b><div className="muted">Click the button, then in the print window choose <b>Save as PDF</b> as the destination.</div></div>
        <label style={{ margin: 0 }}>Photos per student&nbsp;
          <select value={photos} onChange={(e) => setPhotos(e.target.value)} style={{ width: 90, display: "inline-block" }}>
            {["0", "6", "12", "24", "all"].map((o) => <option key={o} value={o}>{o}</option>)}
          </select></label>
        <button disabled={!ready} onClick={() => { fetch(`/api/admin/exams/${id}/storage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "exported" }) }).catch(() => {}); window.print(); }}>{ready ? "Print / Save as PDF" : `Loading photos ${loaded}/${totalImgs}…`}</button>
      </div>

      <section className="cover">
        <h1>{data.exam.title}{data.exam.section ? <span className="muted"> · Section {data.exam.section}</span> : null}</h1>
        <p className="muted">Results report · generated {fmt(data.generatedAt)}</p>
        <p>Enrolled: <b>{data.enrolled}</b> · Attempted: <b>{st.length}</b> · Disqualified: <b>{dq}</b> · Average mark: <b>{avg}</b> / {data.exam.totalMarks} · Duration {data.exam.durationMin} min · Violation limit {data.exam.maxStrikes}{data.exam.autoDisqualify ? " (auto-disqualify)" : " (review only)"}</p>
        <table><thead><tr><th>#</th><th>Student ID</th><th>Section</th><th>Name</th><th>Email</th><th>Status</th><th>Marks</th><th>Violations</th></tr></thead><tbody>
          {st.map((s, i) => <tr key={s.studentId}><td>{i + 1}</td><td>{s.studentId}</td><td>{s.section ?? "—"}</td><td>{s.name}</td><td>{s.email ?? "—"}</td><td>{statusLabel[s.status] ?? s.status}</td><td>{s.score ?? "—"} / {data.exam.totalMarks}</td><td>{s.strikes}</td></tr>)}
        </tbody></table>
      </section>

      {st.map((s) => (
        <section className="student" key={s.studentId}>
          <h2>{s.name} <span className="muted">({s.studentId})</span></h2>
          <p className="muted">{s.email ?? "no email"} · Started {fmt(s.startedAt)} · Finished {fmt(s.submittedAt)}</p>
          <p><b>{statusLabel[s.status] ?? s.status}</b> · Marks: <b>{s.score ?? "—"} / {data.exam.totalMarks}</b> · Violations: <b>{s.strikes}</b></p>

          {s.dqReason && (
            <div className="dq"><b>Reason for disqualification:</b> {s.dqReason}
              {s.violations.length > 0 && <ol>{s.violations.map((v: any, i: number) => <li key={i}>{new Date(v.time).toLocaleTimeString()} — {v.text}</li>)}</ol>}
            </div>
          )}
          {!s.dqReason && s.violations.length > 0 && (
            <div className="warnbox"><b>Violations recorded ({s.violations.length}):</b>
              <ol>{s.violations.map((v: any, i: number) => <li key={i}>{new Date(v.time).toLocaleTimeString()} — {v.text}</li>)}</ol></div>
          )}

          {s.photos.length > 0 && (
            <div className="photos"><b>Webcam photos</b> <span className="muted">({s.photos.length} of {s.photoCount})</span>
              <div className="pgrid">
                {s.photos.map((p: any, i: number) => (
                  <figure key={p.id + i}>
                    <img src={`/api/admin/snapshots/${p.id}`} width={150} height={112} alt="" onLoad={() => setLoaded((n) => n + 1)} onError={() => setLoaded((n) => n + 1)} />
                    <figcaption>{new Date(p.at).toLocaleTimeString()}</figcaption>
                  </figure>
                ))}
              </div></div>
          )}

          <h3>This student's paper</h3>
          {s.questions.map((q: any, i: number) => {
            const g = s.grades?.find((x: any) => x.id === q.id);
            return (
              <div className="qa" key={q.id}>
                <div><b>Q{i + 1}</b> <span className="muted">[{q.marks} marks · {q.type}]</span> {q.text}</div>
                {q.options && <div className="muted">Options: {q.options.join(" | ")}</div>}
                {(s.images ?? []).filter((im: any) => im.questionId === q.id).length > 0 && (
                  <div className="pgrid">{(s.images ?? []).filter((im: any) => im.questionId === q.id).map((im: any, n: number) => (
                    <figure key={im.id}><img src={`/api/admin/images/${im.id}`} width={220} height={220} style={{ objectFit: "contain" }} alt="" onLoad={() => setLoaded((x) => x + 1)} onError={() => setLoaded((x) => x + 1)} /><figcaption>Handwritten page {n + 1}{im.source === "gallery" ? " (gallery)" : ""}</figcaption></figure>
                  ))}</div>
                )}
                <div className="ans"><b>Answer:</b> {s.answers[q.id] ? <span style={{ whiteSpace: "pre-wrap" }}>{s.answers[q.id]}</span> : <i>no answer</i>}</div>
                <div className="muted">Expected: {q.answerKey}</div>
                {g && <div><b>{g.marks} / {g.max}</b> — {g.comment}</div>}
              </div>
            );
          })}
          {s.feedback && <p><b>Overall feedback:</b> {s.feedback}</p>}
        </section>
      ))}
    </div>
  );
}

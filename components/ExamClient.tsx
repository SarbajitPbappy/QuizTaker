"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { cameraErrorMessage } from "@/lib/camera";
import AnswerPhotos, { type AnswerImg } from "./AnswerPhotos";

type Q = { id: string; type: "mcq" | "short" | "long" | "math"; text: string; options?: string[]; marks: number };
type Phase = "loading" | "rules" | "running" | "done" | "dq" | "kicked" | "error";

export default function ExamClient({ attemptId }: { attemptId: string }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [msg, setMsg] = useState("");
  const [title, setTitle] = useState("");
  const [qs, setQs] = useState<Q[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [left, setLeft] = useState(0);
  const [strikes, setStrikes] = useState(0);
  const [maxStrikes, setMaxStrikes] = useState(3);
  const [autoDq, setAutoDq] = useState(false);
  const [who, setWho] = useState({ studentId: "", name: "" });
  const [away, setAway] = useState(false);
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [envMsg, setEnvMsg] = useState("");
  const [images, setImages] = useState<AnswerImg[]>([]);
  const [allowGallery, setAllowGallery] = useState(false);
  const capturing = useRef(false); // true while the in-page photo camera is open: the proctor camera is paused, not "off"
  const [stamp, setStamp] = useState(() => new Date());

  const ans = useRef(answers); ans.current = answers;
  const phaseRef = useRef<Phase>("loading"); phaseRef.current = phase;
  const dirty = useRef(false);
  const lastLen = useRef<Record<string, number>>({});
  const [requireCam, setRequireCam] = useState(false);
  const [camOff, setCamOff] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const sticky = useRef(false); // screenshot-style events keep content hidden until the student clicks "Return"
  const dupTab = useRef(false); // set when the same attempt is already open in another tab

  useEffect(() => {
    (async () => {
      const r = await fetch(`/api/attempt/${attemptId}`);
      const d = await r.json();
      if (dupTab.current) return; // this tab was already refused; never let the page load override that
      if (!d.ok) { setMsg(d.error); return setPhase(r.status === 401 ? "kicked" : "error"); }
      setTitle(d.title); setRequireCam(!!d.requireCamera); setWho(d.student); setStrikes(d.strikes); setMaxStrikes(d.maxStrikes); setAutoDq(d.autoDisqualify);
      if (d.status === "disqualified") { setPhase("dq"); return; }
      if (["submitted", "graded"].includes(d.status)) return setPhase("done");
      setImages(d.images ?? []); setAllowGallery(!!d.allowGallery);
      setQs(d.questions); setAnswers(d.answers); setLeft(d.remainingSec); setPhase("rules");
    })();
  }, [attemptId]);

  const handleDq = useCallback(() => {
    phaseRef.current = "dq"; setPhase("dq"); exitFs();
    streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null;
  }, []);

  const report = useCallback(async (type: string, detail?: string) => {
    if (phaseRef.current !== "running") return;
    try {
      const r = await fetch(`/api/attempt/${attemptId}/event`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, detail }) });
      const d = await r.json();
      if (r.status === 401) return setPhase("kicked");
      if (d.ok) {
        if (d.strikes > 0) { setStrikes(d.strikes); }
        if (d.status === "disqualified") { handleDq(); }
        else if (["tab_hidden", "fullscreen_exit", "printscreen", "screenshot_shortcut", "devtools", "paste", "copy", "cut", "window_blur", "print", "multi_monitor"].includes(type))
          setNotice(`Violation recorded: ${type.replace(/_/g, " ")} (${d.strikes}/${d.maxStrikes}).`);
      }
    } catch { /* offline: server logs a heartbeat gap */ }
  }, [attemptId, handleDq]);

  const submit = useCallback(async (auto = false) => {
    if (submitting) return;
    setSubmitting(true);
    try {
      const r = await fetch(`/api/attempt/${attemptId}/submit`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers: ans.current }) });
      const d = await r.json();
      if (!d.ok) { setMsg(d.error); setSubmitting(false); return; }
      exitFs(); setPhase("done");
    } catch { setMsg("Network problem while submitting. Retrying…"); setSubmitting(false); if (auto) setTimeout(() => submit(true), 3000); }
  }, [attemptId, submitting]);

  async function begin() {
    if (dupTab.current) return;
    const problem = envProblem();
    if (problem) { setEnvMsg(problem); return; }
    setEnvMsg("");
    if (requireCam) {
      let permState: string | undefined;
      try { permState = (await navigator.permissions?.query({ name: "camera" as PermissionName }))?.state; } catch { /* not supported */ }
      try { streamRef.current = await openCamera(); }
      catch (e: any) { setEnvMsg(cameraErrorMessage(e, permState)); return; }
    }
    else if (qs.some((q) => q.type === "math")) {
      // ask for camera permission now (on the rules screen) so it never pops up in the middle of the exam
      try { (await openCamera("environment")).getTracks().forEach((t) => t.stop()); }
      catch (e: any) { if (!allowGallery) { setEnvMsg("This exam has handwritten questions. " + cameraErrorMessage(e)); return; } }
    }
    if (canFullscreen()) { try { await document.documentElement.requestFullscreen(); } catch { /* proceed; logged below */ } }
    setPhase("running");
    phaseRef.current = "running";
    if (canFullscreen() && !document.fullscreenElement) report("fullscreen_denied");
    report("session_start", `${navigator.platform} | ${screen.width}x${screen.height} | ${navigator.userAgent}`.slice(0, 290));
  }

  // printing the exam page is blocked (CSS only applies while this class is present)
  useEffect(() => { document.body.classList.add("exam-mode"); return () => document.body.classList.remove("exam-mode"); }, []);

  // The same attempt must not be open in two tabs/windows.
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const ch = new BroadcastChannel(`quiz-${attemptId}`);
    ch.onmessage = (m) => {
      if (m.data === "hello" && phaseRef.current === "running") { ch.postMessage("here"); report("second_tab", "exam opened in another tab"); }
      if (m.data === "here" && phaseRef.current !== "running") { dupTab.current = true; setMsg("This exam is already open in another tab or window. Close this one."); setPhase("error"); }
    };
    ch.postMessage("hello");
    return () => ch.close();
  }, [attemptId, report]);

  // show the student their own camera preview (they can see they are being checked)
  useEffect(() => {
    if (phase === "running" && videoRef.current && streamRef.current) { videoRef.current.srcObject = streamRef.current; videoRef.current.play().catch(() => {}); }
  }, [phase, camOff]);

  // webcam: periodic photos for the teacher + camera-off / camera-covered detection
  useEffect(() => {
    if (phase !== "running" || !requireCam) return;
    const canvas = document.createElement("canvas"); canvas.width = 320; canvas.height = 240;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    let covered = 0, stopped = false, timer: any;
    const FD = (window as any).FaceDetector; // only some browsers (e.g. Chrome on Android) have it
    const detector = FD ? new FD({ fastMode: true, maxDetectedFaces: 4 }) : null;
    const watch = setInterval(() => {
      const t = streamRef.current?.getVideoTracks()[0];
      if (capturing.current) return;
      if (!t || t.readyState === "ended") { clearInterval(watch); setCamOff(true); report("camera_off", "camera stream ended"); }
    }, 3000);
    const snap = async () => {
      const v = videoRef.current;
      if (!capturing.current && v && v.readyState >= 2 && v.videoWidth) {
        ctx.drawImage(v, 0, 0, 320, 240);
        if (isCovered(ctx)) { if (++covered >= 2) { covered = 0; report("camera_blocked", "camera image is dark/uniform (covered?)"); } } else covered = 0;
        if (detector) { try { const faces = await detector.detect(canvas); if (faces.length === 0) report("no_face"); else if (faces.length > 1) report("multiple_faces", `${faces.length} faces`); } catch { /* ignore */ } }
        const blob: Blob | null = await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.55));
        if (blob) fetch(`/api/attempt/${attemptId}/snapshot`, { method: "POST", headers: { "Content-Type": "image/jpeg" }, body: blob }).catch(() => {});
      }
      if (!stopped) timer = setTimeout(snap, 30000 + Math.random() * 20000);
    };
    timer = setTimeout(snap, 3000);
    return () => { stopped = true; clearTimeout(timer); clearInterval(watch); };
  }, [phase, requireCam, attemptId, report]);

  const pauseProctor = useCallback(() => {
    capturing.current = true;
    if (requireCam) { streamRef.current?.getTracks().forEach((t) => t.stop()); } // phones cannot open two cameras at once
  }, [requireCam]);
  const resumeProctor = useCallback(async () => {
    if (requireCam && phaseRef.current === "running") {
      try { streamRef.current = await openCamera(); setCamOff(false); } catch { setCamOff(true); }
    }
    capturing.current = false;
    if (videoRef.current && streamRef.current) { videoRef.current.srcObject = streamRef.current; videoRef.current.play().catch(() => {}); }
  }, [requireCam]);

  // release the camera when the exam ends
  useEffect(() => {
    if (["done", "dq", "kicked", "error"].includes(phase)) { streamRef.current?.getTracks().forEach((t) => t.stop()); streamRef.current = null; }
  }, [phase]);

  // refresh the watermark timestamp (makes leaked photos traceable to a moment)
  useEffect(() => { const t = setInterval(() => setStamp(new Date()), 15000); return () => clearInterval(t); }, []);

  // countdown (resynced from the server on every autosave)
  useEffect(() => {
    if (phase !== "running") return;
    const t = setInterval(() => setLeft((l) => { if (l <= 1) { clearInterval(t); submit(true); return 0; } return l - 1; }), 1000);
    return () => clearInterval(t);
  }, [phase, submit]);

  // autosave + live sync with the server (violation count, disqualification, time). Runs every 5 s and
  // the moment the student comes back to the window, so a missed reply can never leave the page out of date.
  const sync = useCallback(async () => {
    if (phaseRef.current !== "running") return;
    try {
      // Answers are only sent when they changed since the last successful sync; otherwise this is just a tiny heartbeat.
      const sent = ans.current;
      const r = await fetch(`/api/attempt/${attemptId}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(dirty.current ? { answers: sent } : {}) });
      if (r.status === 401) { setPhase("kicked"); return; }
      const d = await r.json();
      if (!d.ok) return;
      if (typeof d.strikes === "number") setStrikes(d.strikes);
      if (d.status === "disqualified") return handleDq();
      if (d.status === "submitted" || d.status === "graded") { exitFs(); setPhase("done"); return; }
      setLeft(d.remainingSec);
      if (ans.current === sent) dirty.current = false; // keep "dirty" if the student typed while this request was in flight
    } catch { /* offline: next tick retries */ }
  }, [attemptId, handleDq]);

  useEffect(() => {
    if (phase !== "running") return;
    const t = setInterval(sync, 8000);
    const onBack = () => { if (!document.hidden) sync(); };
    document.addEventListener("visibilitychange", onBack); window.addEventListener("focus", sync);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onBack); window.removeEventListener("focus", sync); };
  }, [phase, sync]);

  // disqualified: go back to the home page automatically
  useEffect(() => {
    if (phase !== "dq") return;
    const t = setTimeout(() => { window.location.href = "/"; }, 3000);
    return () => clearTimeout(t);
  }, [phase]);

  // ---- anti-cheat listeners ----
  useEffect(() => {
    if (phase !== "running") return;
    const on = (t: any, ev: string, fn: any, opt?: any) => { t.addEventListener(ev, fn, opt); return () => t.removeEventListener(ev, fn, opt); };
    const offs: Array<() => void> = [];
    offs.push(on(document, "visibilitychange", () => { if (document.hidden) { setAway(true); report("tab_hidden"); } }));
    offs.push(on(window, "blur", () => { setAway(true); report("window_blur"); }));
    offs.push(on(window, "focus", () => { if (!sticky.current && !document.hidden && (!canFullscreen() || document.fullscreenElement)) setAway(false); }));
    offs.push(on(document, "fullscreenchange", () => {
      if (!document.fullscreenElement) { setAway(true); report("fullscreen_exit"); } else if (!sticky.current && !document.hidden) setAway(false);
    }));
    const block = (type: string) => (e: Event) => { e.preventDefault(); report(type); };
    offs.push(on(document, "copy", block("copy")));
    offs.push(on(document, "cut", block("cut")));
    offs.push(on(document, "paste", block("paste")));
    offs.push(on(document, "contextmenu", (e: Event) => { e.preventDefault(); report("contextmenu"); }));
    offs.push(on(document, "dragstart", (e: Event) => e.preventDefault()));
    offs.push(on(window, "beforeprint", () => report("print")));
    offs.push(on(window, "beforeunload", (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; }));
    let lastShot = 0;
    const shot = (detail: string) => { sticky.current = true; setAway(true); if (Date.now() - lastShot > 1500) { lastShot = Date.now(); report("screenshot_shortcut", detail); } };
    offs.push(on(window, "keydown", (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const c = e.code; // physical key: reliable even when Shift changes the character (e.g. Shift+4 = "$")
      const mod = e.ctrlKey || e.metaKey;
      if (c === "PrintScreen" || k === "printscreen") { shot("PrintScreen"); }
      else if (e.metaKey && e.shiftKey && ["Digit3", "Digit4", "Digit5", "Digit6", "KeyS"].includes(c)) { e.preventDefault(); shot("Cmd/Win+Shift+" + c.replace(/^(Digit|Key)/, "")); }
      else if (e.ctrlKey && e.shiftKey && c === "KeyS") { e.preventDefault(); shot("Ctrl+Shift+S"); }
      else if (c === "F12" || (mod && e.shiftKey && ["KeyI", "KeyJ", "KeyC"].includes(c)) || (e.metaKey && e.altKey && ["KeyI", "KeyJ", "KeyC"].includes(c))) { e.preventDefault(); report("devtools", "devtools shortcut"); }
      else if (mod && ["KeyP", "KeyS", "KeyU", "KeyA", "KeyF", "KeyC", "KeyV", "KeyX", "KeyG", "KeyR"].includes(c)) { e.preventDefault(); if (c === "KeyP") report("print"); else report("shortcut_blocked", c.replace("Key", "")); }
    }, true));
    offs.push(on(window, "keyup", (e: KeyboardEvent) => {
      if (e.code === "PrintScreen" || e.key === "PrintScreen") { navigator.clipboard?.writeText("Exam content is protected").catch(() => {}); shot("PrintScreen (keyup)"); }
    }, true));
    // cursor leaving the page (snipping overlays, second screen): hide the content until it returns
    offs.push(on(document.documentElement, "mouseleave", () => { setAway(true); report("mouse_left"); }));
    offs.push(on(document.documentElement, "mouseenter", () => { if (!sticky.current && document.hasFocus() && (!canFullscreen() || document.fullscreenElement)) setAway(false); }));
    // extra monitor connected mid-exam
    const mon = setInterval(() => { if ((screen as any).isExtended) report("multi_monitor", "second display detected"); }, 4000);
    // devtools docked-window heuristic: log only (too many false positives to punish)
    const dt = setInterval(() => { if (window.outerWidth - window.innerWidth > 200 || window.outerHeight - window.innerHeight > 260) report("resize", "viewport shrink (possible devtools)"); }, 5000);
    history.pushState(null, "", location.href);
    offs.push(on(window, "popstate", () => { history.pushState(null, "", location.href); report("back_nav"); }));
    return () => { offs.forEach((f) => f()); clearInterval(dt); clearInterval(mon); };
  }, [phase, report]);

  function setAnswer(id: string, v: string, text = false) {
    const prev = lastLen.current[id] ?? 0;
    if (text && v.length - prev > 40) report("paste_burst", `${v.length - prev} chars at once in ${id}`);
    lastLen.current[id] = v.length;
    dirty.current = true;
    setAnswers((a) => ({ ...a, [id]: v }));
  }

  if (phase === "loading") return <div className="wrap">Loading…</div>;
  if (phase === "kicked") return <Msg title="Session ended" body="You were logged out (for example, you logged in from another device). Only one active session is allowed." />;
  if (phase === "error") return <Msg title="Cannot open exam" body={msg} />;
  if (phase === "dq") return <Msg title="Disqualified" body="Your attempt was closed because of repeated rule violations. Your teacher will review it. Returning to the home page…" home />;
  if (phase === "done") return <Msg title="Submitted" body="Your answers have been submitted. Your teacher will share results." home />;

  if (phase === "rules") return (
    <div className="wrap" style={{ maxWidth: 640 }}>
      <h1>{title}</h1>
      <div className="card">
        <h2>Before you begin</h2>
        <ul>
          <li>The exam runs in <b>full-screen</b>. Leaving full-screen, switching tabs/windows, copying, pasting, printing or taking screenshots is recorded as a violation.</li>
          <li>You get <b>{maxStrikes} violations</b>{autoDq ? " — after that your attempt is closed automatically" : " — every violation is reviewed by your teacher and may lead to disqualification"}.</li>
          <li>Your ID and name are watermarked on the page. Do not share or photograph the questions.</li>
          <li>Your work autosaves. The timer is controlled by the server ({Math.floor(left / 60)} min left). The exam submits automatically at zero.</li>
          <li>Only one login is allowed. Logging in elsewhere ends this session. Use <b>one screen</b> and <b>one tab</b>. Phones, tablets and laptops are all fine.</li>
          {qs.some((q) => q.type === "math") && <li><b>Handwritten questions.</b> For maths questions, write your solution on paper and photograph it with the in-page camera button (one photo, or several pages). Photos are saved at once. Do not open your phone's camera app: leaving this page is a violation.</li>}
          {requireCam && <li><b>Camera required.</b> Your camera shows a small preview during the exam and a photo is saved every 30–50 seconds for your teacher to review. Sit in a lit place with your face visible, do not cover the camera, and keep other people out of view. Photos are used only for this exam's review.</li>}
        </ul>
        {envMsg && <div className="err">{envMsg}</div>}
        <button onClick={begin}>I understand — start in full-screen</button>
      </div>
    </div>
  );

  const mm = String(Math.floor(left / 60)).padStart(2, "0"), ss = String(left % 60).padStart(2, "0");
  const wm = `<svg xmlns='http://www.w3.org/2000/svg' width='420' height='170'><text x='10' y='95' transform='rotate(-25 210 85)' font-size='18' fill='black' font-family='sans-serif'>${esc(who.studentId)} ${esc(who.name)} ${stamp.toISOString().slice(5, 16).replace('T', ' ')}</text></svg>`;
  return (
    <div className="noselect">
      <div className="watermark" style={{ backgroundImage: `url("data:image/svg+xml;utf8,${encodeURIComponent(wm)}")` }} />
      <div className="timer"><span>{title}</span><span>Violations {strikes}/{maxStrikes} · {mm}:{ss}</span></div>
      {away && (
        <div className="overlay">
          <h1>Exam paused from view</h1>
          <p>Return to the exam. This was recorded.</p>
          <button onClick={async () => { sticky.current = false; if (canFullscreen()) { try { await document.documentElement.requestFullscreen(); } catch { /* ignore */ } } setAway(false); }}>Return to the exam</button>
        </div>
      )}
      {requireCam && !camOff && <video ref={videoRef} muted playsInline style={{ position: "fixed", right: 10, bottom: 10, width: 112, height: 84, borderRadius: 8, border: "2px solid #2b8a3e", zIndex: 45, transform: "scaleX(-1)", objectFit: "cover", background: "#000" }} />}
      {camOff && !capturing.current && (
        <div className="overlay" style={{ zIndex: 70 }}>
          <h1>Camera is off</h1>
          <p>Your camera stopped. Turn it back on to continue. This was recorded.</p>
          <button onClick={async () => { try { streamRef.current = await openCamera(); setCamOff(false); } catch { /* still off */ } }}>Turn camera on</button>
        </div>
      )}
      {confirmSubmit && (
        <div className="overlay" style={{ zIndex: 60 }}>
          <h1>Submit your exam?</h1>
          <p>You cannot change answers afterwards.</p>
          <div className="row"><button onClick={() => { setConfirmSubmit(false); submit(); }}>Yes, submit</button><button className="sec" onClick={() => setConfirmSubmit(false)}>Keep working</button></div>
        </div>
      )}
      <div className="wrap" style={{ filter: away ? "blur(20px)" : "none" }}>
        {notice && <div className="card" style={{ background: "#fff3bf" }}>{notice}</div>}
        {qs.map((q, i) => (
          <div className="card q" key={q.id}>
            <h3>Q{i + 1}. <span className="muted">[{q.marks} marks]</span></h3>
            <div style={{ whiteSpace: "pre-wrap", marginBottom: 8 }}>{q.text}</div>
            {q.type === "mcq" && q.options?.map((o) => (
              <label className="opt" key={o}><input type="radio" name={q.id} checked={answers[q.id] === o} onChange={() => setAnswer(q.id, o)} />{o}</label>
            ))}
            {q.type === "math" && <AnswerPhotos attemptId={attemptId} qid={q.id} label={`${who.studentId} Q${i + 1}`} allowGallery={allowGallery} images={images} setImages={setImages} pauseProctor={pauseProctor} resumeProctor={resumeProctor} />}
            {q.type !== "mcq" && (
              <textarea value={answers[q.id] ?? ""} onChange={(e) => setAnswer(q.id, e.target.value, true)}
                onPaste={(e) => e.preventDefault()} onDrop={(e) => e.preventDefault()} spellCheck={false} autoComplete="off"
                placeholder={q.type === "math" ? "Optional: type your working or final answer here (the photo is graded too)" : undefined}
                style={{ minHeight: q.type === "long" ? 220 : q.type === "math" ? 70 : 100 }} />
            )}
          </div>
        ))}
        {msg && <div className="err">{msg}</div>}
        <button disabled={submitting} onClick={() => setConfirmSubmit(true)}>{submitting ? "Submitting & grading…" : "Submit exam"}</button>
      </div>
    </div>
  );
}

function envProblem(): string | null {
  if ((navigator as any).webdriver) return "Automated browsers are not allowed.";
  if ((screen as any).isExtended) return "A second monitor is connected. Disconnect it (use one screen only) and reload the page.";
  return null;
}
const canFullscreen = () => typeof document.documentElement.requestFullscreen === "function"; // not available on iPhone
async function openCamera(facing: "user" | "environment" = "user") {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error("no camera API"), { name: "NoCameraApi" });
  return navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 480 }, height: { ideal: 360 } }, audio: false });
}
/** True when the frame is very dark or almost uniform: camera covered / lens blocked. */
function isCovered(ctx: CanvasRenderingContext2D): boolean {
  const d = ctx.getImageData(0, 0, 320, 240).data;
  let sum = 0, sq = 0, n = 0;
  for (let i = 0; i < d.length; i += 64) { const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; sum += y; sq += y * y; n++; }
  const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
  return mean < 14 || sd < 5;
}
const esc = (s: string) => s.replace(/[<>&'"]/g, "");
function exitFs() { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); }
function Msg({ title, body, home }: { title: string; body: string; home?: boolean }) {
  return (<div className="wrap" style={{ maxWidth: 560 }}><div className="card"><h1>{title}</h1><p>{body}</p>{home && <a className="btn" href="/">Back to home</a>}</div></div>);
}

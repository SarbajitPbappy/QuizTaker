"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { cameraErrorMessage } from "@/lib/camera";

export type AnswerImg = { id: string; questionId: string; source: string };

const MAX_SIDE = 1600;
const PER_QUESTION = 6;

/** Draws a frame/bitmap to a canvas, stamps the student's ID and the time on it, and encodes a JPEG of about 300 KB. */
async function toStampedJpeg(source: CanvasImageSource, w: number, h: number, label: string): Promise<Blob | null> {
  const k = Math.min(1, MAX_SIDE / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * k); c.height = Math.round(h * k);
  const g = c.getContext("2d")!;
  g.drawImage(source, 0, 0, c.width, c.height); // re-encoding drops all camera metadata (location, device...)
  g.fillStyle = "rgba(0,0,0,0.6)"; g.fillRect(0, c.height - 28, c.width, 28);
  g.fillStyle = "#fff"; g.font = "16px sans-serif";
  g.fillText(`${label}  ${new Date().toISOString().replace("T", " ").slice(0, 19)} UTC`, 8, c.height - 9);
  let blob: Blob | null = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.72));
  if (blob && blob.size > 700_000) blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.5));
  return blob;
}

/**
 * Photo answers for a handwritten (math) question: the student writes on paper and photographs it.
 * "One photo" replaces the previous one; "Several pages" keeps taking photos. Each photo is uploaded at once.
 * The camera runs INSIDE the page (never the phone's camera app), so the exam is never left and no violation is raised.
 */
export default function AnswerPhotos(props: {
  attemptId: string; qid: string; label: string; allowGallery: boolean;
  images: AnswerImg[]; setImages: (f: (prev: AnswerImg[]) => AnswerImg[]) => void;
  pauseProctor: () => void; resumeProctor: () => Promise<void>;
}) {
  const { attemptId, qid, label, allowGallery, images, setImages } = props;
  const mine = images.filter((i) => i.questionId === qid);
  const [mode, setMode] = useState<"single" | "batch">(mine.length > 1 ? "batch" : "single");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(0);
  const [err, setErr] = useState("");
  const [flash, setFlash] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const modeRef = useRef(mode); modeRef.current = mode;
  const mineRef = useRef(mine); mineRef.current = mine;

  const upload = useCallback(async (blob: Blob, source: "camera" | "gallery") => {
    setBusy((n) => n + 1); setErr("");
    try {
      const r = await fetch(`/api/attempt/${attemptId}/image?q=${encodeURIComponent(qid)}`, { method: "POST", headers: { "Content-Type": "image/jpeg", "x-source": source }, body: blob });
      const d = await r.json();
      if (!d.ok) { setErr(d.error || "Could not save the photo. Try again."); return false; }
      const old = modeRef.current === "single" ? mineRef.current : []; // single mode: the new photo replaces the old one
      setImages((prev) => [...prev.filter((i) => !old.some((o) => o.id === i.id)), d.image]);
      for (const o of old) fetch(`/api/attempt/${attemptId}/image/${o.id}`, { method: "DELETE" }).catch(() => {});
      setFlash("Saved ✓"); setTimeout(() => setFlash(""), 1500);
      return true;
    } catch { setErr("Network problem: the photo was not saved. Try again."); return false; }
    finally { setBusy((n) => n - 1); }
  }, [attemptId, qid, setImages]);

  // Camera overlay lifecycle: pause the proctoring camera, open the back camera, and always restore it.
  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null; let cancelled = false;
    (async () => {
      props.pauseProctor();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return; }
        if (videoRef.current) { videoRef.current.srcObject = stream; await videoRef.current.play().catch(() => {}); }
      } catch (e: any) { setErr(cameraErrorMessage(e)); setOpen(false); }
    })();
    return () => { cancelled = true; stream?.getTracks().forEach((t) => t.stop()); props.resumeProctor(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  async function shoot() {
    const v = videoRef.current; if (!v || !v.videoWidth) return;
    if (mine.length >= PER_QUESTION && mode === "batch") { setErr(`At most ${PER_QUESTION} photos per question.`); return; }
    const blob = await toStampedJpeg(v, v.videoWidth, v.videoHeight, label);
    if (!blob) { setErr("Could not take the photo. Try again."); return; }
    const ok = await upload(blob, "camera");
    if (ok && mode === "single") setOpen(false); // one photo: done
  }

  async function fromGallery(files: FileList | null) {
    if (!files) return;
    for (const f of Array.from(files).slice(0, mode === "single" ? 1 : PER_QUESTION)) {
      try { const bmp = await createImageBitmap(f); const blob = await toStampedJpeg(bmp, bmp.width, bmp.height, `${label} (gallery)`); if (blob) await upload(blob, "gallery"); }
      catch { setErr("That file could not be read as a photo."); }
    }
  }

  async function remove(id: string) {
    setErr("");
    const r = await fetch(`/api/attempt/${attemptId}/image/${id}`, { method: "DELETE" }).then((x) => x.json()).catch(() => ({ ok: false }));
    if (r.ok) setImages((prev) => prev.filter((i) => i.id !== id)); else setErr("Could not delete the photo.");
  }

  return (
    <div style={{ border: "1px dashed #8793c4", borderRadius: 10, padding: 12, marginTop: 10, background: "#f8f9ff" }}>
      <b>Your handwritten solution (photo)</b>
      <div className="muted">Write your solution on paper, then photograph it with your camera. Keep the page flat and well lit.</div>
      <div className="row" style={{ margin: "8px 0" }}>
        <button type="button" className={mode === "single" ? "small" : "sec small"} onClick={() => setMode("single")}>One photo</button>
        <button type="button" className={mode === "batch" ? "small" : "sec small"} onClick={() => setMode("batch")}>Several pages</button>
        <button type="button" onClick={() => { setErr(""); setOpen(true); }}>📷 {mine.length ? (mode === "single" ? "Retake photo" : "Add page") : "Take photo"}</button>
        {allowGallery && <label className="btn sec" style={{ margin: 0, cursor: "pointer" }}>Choose from gallery<input type="file" accept="image/*" multiple={mode === "batch"} style={{ display: "none" }} onChange={(e) => { fromGallery(e.target.files); e.target.value = ""; }} /></label>}
      </div>
      {mine.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {mine.map((i, n) => (
            <div key={i.id} style={{ position: "relative" }}>
              <img src={`/api/attempt/${attemptId}/image/${i.id}`} alt={`page ${n + 1}`} width={110} height={110} style={{ objectFit: "cover", borderRadius: 6, border: "1px solid #c9d0e0" }} />
              <button type="button" aria-label={`delete photo ${n + 1}`} onClick={() => remove(i.id)} style={{ position: "absolute", top: 2, right: 2, padding: "0 6px", background: "#d6336c" }}>✕</button>
              <div className="muted" style={{ fontSize: ".72rem", textAlign: "center" }}>{mode === "batch" || mine.length > 1 ? `Page ${n + 1}` : "Saved"}{i.source === "gallery" ? " · gallery" : ""}</div>
            </div>
          ))}
        </div>
      )}
      <div className="muted" style={{ marginTop: 6 }}>{busy > 0 ? "Saving…" : mine.length ? `${mine.length} photo${mine.length > 1 ? "s" : ""} saved` : "No photo yet"} {flash && <b style={{ color: "#2b8a3e" }}>{flash}</b>}</div>
      {err && <div className="err">{err}</div>}

      {open && (
        <div style={{ position: "fixed", inset: 0, zIndex: 90, background: "#000", display: "flex", flexDirection: "column" }}>
          <video ref={videoRef} playsInline muted autoPlay style={{ flex: 1, minHeight: 0, width: "100%", objectFit: "contain", background: "#000" }} />
          <div style={{ padding: 12, display: "flex", gap: 12, alignItems: "center", justifyContent: "center", background: "#111", color: "#fff", flexWrap: "wrap" }}>
            <span>{mode === "single" ? "One photo mode" : `Several pages: ${mine.length} saved`}{busy > 0 ? " · saving…" : ""}{flash ? ` · ${flash}` : ""}</span>
            <button type="button" onClick={shoot} disabled={busy > 0} style={{ borderRadius: 999, padding: "14px 28px", fontSize: "1.1rem" }}>Capture</button>
            <button type="button" className="sec" onClick={() => setOpen(false)}>{mode === "single" ? "Cancel" : "Done"}</button>
          </div>
          {err && <div className="err" style={{ background: "#fff", padding: 6 }}>{err}</div>}
        </div>
      )}
    </div>
  );
}

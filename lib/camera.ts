/** Turn a getUserMedia failure into instructions a student can act on. */
export function cameraErrorMessage(e: any, permState?: string): string {
  const name = String(e?.name ?? "");
  const base = "This exam requires your camera. ";
  if (name === "NotAllowedError" || name === "PermissionDeniedError" || permState === "denied")
    return base + "The camera is BLOCKED for this site. Click the lock (or camera) icon at the left of the address bar, set Camera to Allow, then reload the page. On a Mac also open System Settings > Privacy & Security > Camera and turn on your browser (then restart the browser). On iPhone: Settings > Safari > Camera > Allow.";
  if (name === "NotFoundError" || name === "OverconstrainedError" || name === "DevicesNotFoundError")
    return base + "No camera was found on this device. Connect or enable a camera and try again.";
  if (name === "NotReadableError" || name === "TrackStartError" || name === "AbortError")
    return base + "The camera is being used by another app or browser tab (Zoom, Teams, Meet, another tab). Close it, then press the button again.";
  if (name === "SecurityError" || name === "NoCameraApi")
    return base + "This browser cannot open the camera here. Open the exam link directly in Chrome or Safari (not inside Facebook, Messenger, WhatsApp or another app) and make sure the address starts with https://.";
  return base + `Camera error${name ? " (" + name + ")" : ""}. Allow camera access in your browser and try again.`;
}

import crypto from "node:crypto";

/**
 * Encrypts small secrets (a teacher's mailbox app password) before they are stored in the database.
 * AES-256-GCM; the key comes from MAIL_SECRET_KEY, or else is derived from SESSION_SECRET.
 * If that secret is ever changed, stored passwords can no longer be decrypted and teachers must enter them again.
 */
function key(): Buffer {
  const base = process.env.MAIL_SECRET_KEY || process.env.SESSION_SECRET;
  if (!base || base.length < 16) throw new Error("SESSION_SECRET (or MAIL_SECRET_KEY) must be set");
  return crypto.createHash("sha256").update("quiztaker-secret-v1:" + base).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), ct.toString("base64url")].join(".");
}

/** Returns null when the value is malformed, tampered with, or the key changed. */
export function decryptSecret(blob: string): string | null {
  try {
    const [v, iv, tag, ct] = blob.split(".");
    if (v !== "v1") return null;
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
    d.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

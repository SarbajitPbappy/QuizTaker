import crypto from "node:crypto";

// No 0/O/1/I/L: codes are read from an email and typed by hand.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 10;

/** A one-time code like "K7M2P-9XQ4R" (about 50 bits, only valid once and only for a limited time). */
export function newAdminCode(): string {
  let s = "";
  for (let i = 0; i < CODE_LENGTH; i++) s += ALPHABET[crypto.randomInt(0, ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/** Accepts what people actually type or paste: any case, spaces, dashes. */
export function normalizeAdminCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function looksLikeAdminCode(input: string): boolean {
  return normalizeAdminCode(input).length === CODE_LENGTH;
}

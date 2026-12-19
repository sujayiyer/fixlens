// Admin auth: ADMIN_TOKEN is exchanged once for an httpOnly cookie (never in URLs).
import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { env } from "./env";

export const ADMIN_COOKIE = "fixlens_admin";

/** Cookie value = hash of the token, so the raw token isn't stored client-side. */
export function adminCookieValue(): string | null {
  return env.adminToken ? createHash("sha256").update(`fixlens:${env.adminToken}`).digest("hex") : null;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function isValidToken(token: string): boolean {
  return Boolean(env.adminToken) && safeEqual(token, env.adminToken!);
}

export function isAdminCookie(value: string | undefined): boolean {
  const expected = adminCookieValue();
  return Boolean(expected && value) && safeEqual(value!, expected!);
}

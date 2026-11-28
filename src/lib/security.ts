import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { db } from "@/db";
import { appRateLimits, appSessions, appUsers } from "@/db/schema";

const SESSION_COOKIE = "magdalena_session";
const SESSION_LIFETIME_SECONDS = 60 * 60 * 24 * 7;

export type SessionUser = { id: number; fullName: string };

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(password, salt, 64);
  return `scrypt:${salt.toString("base64url")}:${derived.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, saltPart, hashPart] = stored.split(":");
  if (scheme !== "scrypt" || !saltPart || !hashPart) return false;
  try {
    const salt = Buffer.from(saltPart, "base64url");
    const expected = Buffer.from(hashPart, "base64url");
    const actual = scryptSync(password, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

export async function getAuthenticatedUser(): Promise<SessionUser | null> {
  const cookieJar = await cookies();
  const token = cookieJar.get(SESSION_COOKIE)?.value;
  if (!token || !/^[A-Za-z0-9_-]{40,50}$/.test(token)) return null;

  const [row] = await db
    .select({ id: appUsers.id, fullName: appUsers.fullName })
    .from(appSessions)
    .innerJoin(appUsers, eq(appSessions.userId, appUsers.id))
    .where(and(eq(appSessions.tokenHash, hashToken(token)), gt(appSessions.expiresAt, new Date())))
    .limit(1);
  return row ?? null;
}

export async function issueSession(response: Response, userId: number): Promise<void> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_LIFETIME_SECONDS * 1000);
  await db.insert(appSessions).values({ userId, tokenHash: hashToken(token), expiresAt });
  if (response instanceof Response && "cookies" in response) {
    (response as Response & { cookies: { set: (name: string, value: string, options: Record<string, unknown>) => void } }).cookies.set(
      SESSION_COOKIE,
      token,
      {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: SESSION_LIFETIME_SECONDS,
      },
    );
  }
}

export async function revokeCurrentSession(): Promise<void> {
  const cookieJar = await cookies();
  const token = cookieJar.get(SESSION_COOKIE)?.value;
  if (token && /^[A-Za-z0-9_-]{40,50}$/.test(token)) {
    await db.delete(appSessions).where(eq(appSessions.tokenHash, hashToken(token)));
  }
}

export function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get("origin");
  const requestHost = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && requestHost) {
    try {
      return new URL(origin).host.toLowerCase() === requestHost.toLowerCase();
    } catch {
      return false;
    }
  }
  return request.headers.get("sec-fetch-site") !== "cross-site";
}

export function unauthorizedResponse(): Response {
  return Response.json({ error: "Wymagane jest zalogowanie." }, { status: 401, headers: { "Cache-Control": "no-store" } });
}

export async function requireUser(): Promise<SessionUser | null> {
  return getAuthenticatedUser();
}

export function csrfErrorResponse(): Response {
  return Response.json({ error: "Odrzucono żądanie cross-site." }, { status: 403 });
}

export async function takePersistentRateLimit(key: string, maxAttempts: number, windowMs: number): Promise<boolean> {
  const now = new Date();
  const resetAt = new Date(now.getTime() + windowMs);
  const [current] = await db.select().from(appRateLimits).where(eq(appRateLimits.key, key)).limit(1);
  if (!current) {
    await db.insert(appRateLimits).values({ key, count: 1, resetsAt: resetAt, updatedAt: now }).onConflictDoNothing();
    return true;
  }
  if (current.resetsAt <= now) {
    await db.update(appRateLimits).set({ count: 1, resetsAt: resetAt, updatedAt: now }).where(eq(appRateLimits.key, key));
    return true;
  }
  if (current.count >= maxAttempts) return false;
  await db.update(appRateLimits).set({ count: current.count + 1, updatedAt: now }).where(eq(appRateLimits.key, key));
  return true;
}

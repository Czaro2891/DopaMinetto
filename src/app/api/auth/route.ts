import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/db";
import { appUsers } from "@/db/schema";
import { csrfErrorResponse, getAuthenticatedUser, hashPassword, isSameOriginRequest, issueSession, revokeCurrentSession, takePersistentRateLimit, verifyPassword } from "@/lib/security";

export const dynamic = "force-dynamic";

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 6;

function clientKey(request: Request): string {
  if (process.env.TRUST_PROXY === "true") {
    return request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "proxy-unknown";
  }
  return "local";
}

export async function GET() {
  const [configured] = await db.select({ id: appUsers.id }).from(appUsers).limit(1);
  const user = configured ? await getAuthenticatedUser() : null;
  return NextResponse.json(
    { setupRequired: !configured, authenticated: Boolean(user), user: user ? { fullName: user.fullName } : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  if (!await takePersistentRateLimit(`auth:${clientKey(request)}`, MAX_ATTEMPTS, WINDOW_MS)) return NextResponse.json({ error: "Zbyt wiele prób. Spróbuj ponownie za 15 minut." }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Nieprawidłowy format żądania." }, { status: 400 });
  }
  if (!body || typeof body !== "object") return NextResponse.json({ error: "Nieprawidłowe dane." }, { status: 400 });
  const data = body as Record<string, unknown>;
  const action = data.action;
  const password = typeof data.password === "string" ? data.password : "";

  if (action === "setup") {
    const firstName = typeof data.firstName === "string" ? data.firstName.trim() : "";
    const lastName = typeof data.lastName === "string" ? data.lastName.trim() : "";
    const fullName = firstName && lastName ? `${firstName} ${lastName}` : typeof data.fullName === "string" ? data.fullName.trim() : "";
    if (fullName.length < 2 || fullName.length > 120) return NextResponse.json({ error: "Podaj imię i nazwisko (2–120 znaków)." }, { status: 400 });
    if (password.length < 12 || password.length > 200) return NextResponse.json({ error: "Hasło musi mieć od 12 do 200 znaków." }, { status: 400 });
    const response = NextResponse.json({ ok: true, authenticated: true, user: { fullName } });
    const [created] = await db.insert(appUsers).values({ id: 1, fullName, passwordHash: hashPassword(password) }).onConflictDoNothing().returning({ id: appUsers.id });
    if (!created) return NextResponse.json({ error: "Konto administratora zostało już utworzone. Zaloguj się." }, { status: 409 });
    await issueSession(response, created.id);
    return response;
  }

  if (action === "login") {
    if (!password || password.length > 200) return NextResponse.json({ error: "Wpisz hasło." }, { status: 400 });
    const [user] = await db.select().from(appUsers).where(eq(appUsers.id, 1)).limit(1);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json({ error: "Nieprawidłowe hasło." }, { status: 401 });
    }
    const response = NextResponse.json({ ok: true, authenticated: true, user: { fullName: user.fullName } });
    await issueSession(response, user.id);
    return response;
  }

  return NextResponse.json({ error: "Nieobsługiwana operacja." }, { status: 400 });
}

export async function DELETE(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  await revokeCurrentSession();
  const response = NextResponse.json({ ok: true });
  response.cookies.set("magdalena_session", "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 0,
  });
  return response;
}

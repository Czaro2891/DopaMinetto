import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companySettings } from "@/db/schema";
import { apiUser, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";

export const dynamic = "force-dynamic";

const endpoints = {
  TEST: "https://api-test.ksef.mf.gov.pl/v2",
  DEMO: "https://api-demo.ksef.mf.gov.pl/v2",
  PROD: "https://api.ksef.mf.gov.pl/v2",
} as const;

type KsefEnvironment = keyof typeof endpoints;

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  await db.insert(companySettings).values({ id: 1 }).onConflictDoNothing();
  const [settings] = await db.select({ ksefEnvironment: companySettings.ksefEnvironment }).from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const environment = (settings?.ksefEnvironment ?? "TEST") as KsefEnvironment;
  return Response.json({ environment, authenticated: false, sendEnabled: false, connectionState: "not_checked" }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  await db.insert(companySettings).values({ id: 1 }).onConflictDoNothing();
  const [settings] = await db.select({ ksefEnvironment: companySettings.ksefEnvironment }).from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const environment = (settings?.ksefEnvironment ?? "TEST") as KsefEnvironment;
  const base = endpoints[environment] ?? endpoints.TEST;

  try {
    const response = await fetch(`${base}/auth/challenge`, {
      method: "POST",
      headers: { "X-Error-Format": "problem-details", Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      return Response.json({ environment, reachable: false, authenticated: false, sendEnabled: false, message: `Serwer KSeF odpowiedział HTTP ${response.status}. Uwierzytelnienie nie zostało potwierdzone.` });
    }
    return Response.json({ environment, reachable: true, authenticated: false, sendEnabled: false, message: "Otrzymano odpowiedź z oficjalnego endpointu challenge. To potwierdza łączność sieciową, nie uwierzytelnienie ani uprawnienia." });
  } catch {
    return Response.json({ environment, reachable: false, authenticated: false, sendEnabled: false, message: "Nie udało się połączyć z KSeF. Sprawdź sieć lub spróbuj później. Uwierzytelnienie pozostaje niepotwierdzone." });
  }
}

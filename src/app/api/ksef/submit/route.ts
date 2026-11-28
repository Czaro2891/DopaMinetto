import { eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { companySettings, customers, invoices } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { buildFa3Xml } from "@/lib/fa3";
import { validateFa3Xml } from "@/lib/ksef-validator";
import { decryptKsefToken } from "@/lib/ksef-config";
import { submitOnce, xmlHash } from "@/lib/ksef-attempts";
import { makeTransport } from "@/lib/ksef-transport";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export async function GET() { return Response.json({ error: "Metoda niedozwolona." }, { status: 405 }); }

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  if (process.env.ALLOW_KSEF_SEND !== "true") return Response.json({ code: "KSEF_SEND_BLOCKED", message: "Wysyłka jest wyłączona w konfiguracji serwera." }, { status: 409 });
  const table = await db.execute(sql`select to_regclass('public.ksef_attempts') is not null as present`);
  if (!table.rows[0]?.present) return Response.json({ code: "KSEF_MIGRATION_REQUIRED", message: "Wysyłka jest zablokowana do czasu zastosowania migracji bazy." }, { status: 503 });
  let data: Record<string, unknown>;
  try { data = await request.json(); } catch { return badRequest("Nieprawidłowe dane."); }
  if (data.confirm !== true || typeof data.invoiceId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.invoiceId)) return badRequest("Wymagane są identyfikator faktury i potwierdzenie wysyłki.");
  const [row] = await db.select({ invoice: invoices, customer: customers }).from(invoices).innerJoin(customers, eq(invoices.customerId, customers.id)).where(eq(invoices.id, data.invoiceId));
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1));
  if (!row || row.invoice.status !== "approved") return badRequest("Wymagana jest zatwierdzona faktura.", 409);
  if (!settings?.companyName || !settings.nip || !settings.street || !settings.postalCode || !settings.city || !settings.ksefToken) return badRequest("Uzupełnij dane firmy i token KSeF.", 409);
  if (settings.ksefEnvironment !== "TEST" && settings.ksefEnvironment !== "DEMO") return badRequest("Wysyłka produkcyjna pozostaje wyłączona.", 409);
  if (settings.vatStatus !== "ACTIVE") return badRequest("Ten wariant generatora obsługuje wyłącznie potwierdzony czynny VAT.", 409);
  const xml = buildFa3Xml(row.invoice, { name: settings.companyName, nip: settings.nip, street: settings.street, postalCode: settings.postalCode, city: settings.city }, row.customer);
  const validation = await validateFa3Xml(xml);
  if (!validation.valid) return badRequest("Faktura nie przeszła walidacji XSD FA(3).", 422);
  let token: string | null;
  try { token = decryptKsefToken(settings.ksefToken); } catch { return badRequest("Nie można odczytać tokena KSeF.", 409); }
  if (!token) return badRequest("Brak tokena KSeF.", 409);
  const result = await submitOnce({ invoiceId: row.invoice.id, environment: settings.ksefEnvironment, sellerNip: settings.nip, hash: xmlHash(xml), actorId: user.id, transport: makeTransport(settings.ksefEnvironment, settings.nip, token, xml) });
  if (result.state === "blocked") return Response.json({ code: "KSEF_ATTEMPT_EXISTS", message: "Istnieje wcześniejsza próba lub faktura nie jest gotowa. Nie wysyłaj ponownie; sprawdź jej status." }, { status: 409 });
  if (result.state === "unknown") return Response.json({ code: "KSEF_OUTCOME_UNKNOWN", message: "Wynik nie jest znany. Ponowna wysyłka jest zablokowana; sprawdź status." }, { status: 202 });
  return Response.json({ success: true, message: "Dokument przekazano do przetworzenia KSeF.", ...result }, { status: 202 });
}

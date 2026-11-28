import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, companySettings, invoices, ksefAttempts } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { KsefClient, type KsefEnvironment } from "@/lib/ksef-client";
import { decryptKsefToken, isKsefProdEnabled } from "@/lib/ksef-config";
import { reconcileAttempt } from "@/lib/ksef-attempts";
import { makeTransport } from "@/lib/ksef-transport";

export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();

  const { id } = await context.params;
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
  if (!invoice) return badRequest("Nie znaleziono faktury.", 404);

  const table = await db.execute(sql`select to_regclass('public.ksef_attempts') is not null as present`);
  const [attempt] = table.rows[0]?.present ? await db.select().from(ksefAttempts).where(eq(ksefAttempts.invoiceId, id)) : [];
  if (attempt) {
    if (!attempt.sessionReference) return Response.json({ status: "unknown", message: "Brak zapisanego numeru sesji. Próba pozostaje zablokowana i wymaga ręcznego wyjaśnienia." });
    if (attempt.environment !== "TEST" && attempt.environment !== "DEMO" && attempt.environment !== "PROD") return badRequest("Nieznane środowisko próby.", 409);
    if (attempt.environment === "PROD" && !isKsefProdEnabled()) return badRequest("Odpytanie KSeF PROD jest wyłączone.", 409);
    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1));
    if (!settings?.ksefToken || settings.nip !== attempt.sellerNip) return badRequest("Potrzebny jest token i zgodny NIP kontekstu użytego przy wysyłce.", 409);
    try {
      const token = decryptKsefToken(settings.ksefToken);
      if (!token) return badRequest("Brak tokena KSeF.", 409);
      const result = await reconcileAttempt(id, makeTransport(attempt.environment, attempt.sellerNip, token));
      return Response.json({ status: result.state, ...result, message: result.state === "unknown" ? "Nie ustalono jednoznacznie wyniku. Ponowna wysyłka pozostaje zablokowana." : "Status sprawdzony w KSeF." });
    } catch {
      return Response.json({ status: "unknown", message: "Nie udało się sprawdzić statusu. Ponowna wysyłka pozostaje zablokowana." }, { status: 502 });
    }
  }

  if (!invoice.ksefReference) {
    return badRequest("Ta faktura nie została jeszcze przekazana do KSeF (brak numeru referencyjnego).", 400);
  }

  // Jeśli już mamy UPO i numer KSeF, nie musimy ponownie pytać MF
  if (invoice.ksefStatus === "accepted" && invoice.ksefNumber && invoice.ksefUpo) {
    return Response.json({
      status: "accepted",
      ksefNumber: invoice.ksefNumber,
      message: "Faktura jest już oficjalnie przyjęta przez KSeF i posiada UPO.",
    });
  }

  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!settings || !settings.nip || !settings.ksefToken) {
    return badRequest("Brak skonfigurowanego NIP lub tokena KSeF w Ustawieniach.", 400);
  }

  // Znajdujemy w logach audytowych numer sesji powiązany z tą fakturą
  const matchingLogs = await db
    .select()
    .from(auditLogs)
    .where(and(eq(auditLogs.entityId, invoice.id), eq(auditLogs.action, "ksef.invoice_submitted")))
    .orderBy(desc(auditLogs.createdAt));
  
  const submitLog = matchingLogs
    .find((l) => l.metadata?.invoiceReference === invoice.ksefReference && l.metadata?.sessionReference);

  const sessionRef = (submitLog?.metadata as Record<string, string>)?.sessionReference;
  const invoiceRef = invoice.ksefReference;

  const recordedEnvironment = submitLog?.metadata?.environment;
  if (recordedEnvironment !== "TEST" && recordedEnvironment !== "DEMO" && recordedEnvironment !== "PROD") {
    return badRequest("Nie można wiarygodnie ustalić środowiska wcześniejszej wysyłki. Sprawdź ją ręcznie w KSeF.", 409);
  }
  const env: KsefEnvironment = recordedEnvironment;
  if (env === "PROD" && !isKsefProdEnabled()) return badRequest("Odpytanie KSeF PROD jest wyłączone.", 409);
  const client = new KsefClient(env);

  try {
    const token = decryptKsefToken(settings.ksefToken);
    if (!token) return badRequest("Brak skonfigurowanego tokena KSeF.", 409);
    const accessToken = await client.authenticateWithKsefToken(settings.nip, token);

    if (sessionRef) {
      // 1. Sprawdzamy stan sesji w KSeF
      const sessionStatus = await client.getSessionStatus(sessionRef, accessToken);
      
      // 2. Pobieramy faktury z sesji
      const sessionInvoices = await client.getSessionInvoices(sessionRef, accessToken);
      const match = sessionInvoices.invoices?.find(
        (inv: { referenceNumber?: string; invoiceReferenceNumber?: string }) =>
          inv.referenceNumber === invoiceRef || inv.invoiceReferenceNumber === invoiceRef
      );

      if (match) {
        // Jeśli faktura ma błąd weryfikacji KSeF (np. kod 440 Duplikat faktury)
        if (match.status?.code && match.status.code >= 400) {
          const errMsg = match.status.details?.[0] || match.status.description || `Błąd KSeF ${match.status.code}`;
          await db
            .update(invoices)
            .set({
              ksefStatus: "rejected",
              updatedAt: new Date(),
            })
            .where(eq(invoices.id, invoice.id));

          await db.insert(auditLogs).values({
            actorId: user.id,
            action: "ksef.invoice_rejected",
            entityType: "invoice",
            entityId: invoice.id,
            metadata: {
              code: match.status.code,
              error: errMsg,
              sessionReference: sessionRef,
            },
          });

          return Response.json({
            status: "rejected",
            code: match.status.code,
            message: `Odrzucono przez KSeF (${match.status.description}): ${errMsg}`,
          });
        }

        if (match.ksefNumber) {
          // Mamy nadany numer KSeF! Pobieramy UPO
          let upoXml: string | null = null;
          try {
            upoXml = await client.getInvoiceUpo(sessionRef, invoiceRef, accessToken);
          } catch (upoErr) {
            console.warn("Nie udało się jeszcze pobrać UPO:", upoErr);
          }

          const [updated] = await db
            .update(invoices)
            .set({
              ksefStatus: "accepted",
              ksefNumber: match.ksefNumber,
              ksefUpo: upoXml || invoice.ksefUpo,
              status: "sent",
              updatedAt: new Date(),
            })
            .where(eq(invoices.id, invoice.id))
            .returning();

          await db.insert(auditLogs).values({
            actorId: user.id,
            action: "ksef.invoice_accepted",
            entityType: "invoice",
            entityId: invoice.id,
            metadata: {
              ksefNumber: match.ksefNumber,
              sessionReference: sessionRef,
              hasUpo: Boolean(upoXml),
            },
          });

          return Response.json({
            status: "accepted",
            ksefNumber: match.ksefNumber,
            hasUpo: Boolean(upoXml),
            message: "Faktura została oficjalnie przyjęta przez Ministerstwo Finansów!",
            invoice: updated,
          });
        }
      }

      return Response.json({
        status: "processing",
        sessionStatus: sessionStatus.status?.description || "W trakcie przetwarzania",
        message: `Faktura jest nadal przetwarzana w KSeF (stan sesji: ${sessionStatus.status?.code ?? "oczekiwanie"}). Spróbuj za chwilę.`,
      });
    }

    return Response.json({
      status: "unknown",
      message: "Brak referencji sesji dla tej faktury w dzienniku audytu.",
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Błąd podczas odpytywania KSeF";
    return badRequest(`Błąd weryfikacji statusu w KSeF: ${msg}`, 502);
  }
}

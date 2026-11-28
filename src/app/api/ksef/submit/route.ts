import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, companySettings, customers, invoices } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { buildFa3Xml } from "@/lib/fa3";
import { validateFa3Xml } from "@/lib/ksef-validator";
import { KsefClient, type KsefEnvironment } from "@/lib/ksef-client";
import { decryptKsefToken, isKsefProdEnabled } from "@/lib/ksef-config";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  return Response.json(
    { error: "Metoda niedozwolona. Do wysyłki faktury do KSeF użyj metod POST." },
    { status: 405 }
  );
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();

  let data: Record<string, unknown>;
  try {
    data = (await request.json()) as Record<string, unknown>;
  } catch {
    return badRequest("Nieprawidłowy format danych.");
  }

  const invoiceId = typeof data.invoiceId === "string" ? data.invoiceId : "";
  if (data.confirm !== true) return badRequest("Wymagane jest jawne potwierdzenie wysyłki.");

  const [row] = await db
    .select({ invoice: invoices, customer: customers })
    .from(invoices)
    .leftJoin(customers, eq(invoices.customerId, customers.id))
    .where(eq(invoices.id, invoiceId))
    .limit(1);

  if (!row || !row.invoice || !row.customer) return badRequest("Nie znaleziono faktury.", 404);
  const invoice = row.invoice;
  const customer = row.customer;

  if (invoice.status !== "approved") {
    return badRequest("Do wysyłki do KSeF można przekazać wyłącznie zatwierdzoną fakturę.", 409);
  }

  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!settings || !settings.companyName || !settings.nip || !settings.street || !settings.postalCode || !settings.city) {
    return badRequest("Uzupełnij profil firmy (nazwa, NIP, adres) przed wysyłką do KSeF.", 409);
  }

  if (!settings.ksefToken) {
    await db.insert(auditLogs).values({
      actorId: user.id,
      action: "ksef.send_blocked",
      entityType: "invoice",
      entityId: invoice.id,
      metadata: { reason: "missing_ksef_token" },
    });
    return Response.json(
      {
        code: "KSEF_TOKEN_MISSING",
        blocked: true,
        message:
          "Wysyłka jest zablokowana: nie skonfigurowano tokena KSeF w Ustawieniach. Uzupełnij token autoryzacyjny, aby zrealizować wysyłkę.",
      },
      { status: 409 }
    );
  }

  // 1. Wygenerowanie XML
  const xml = buildFa3Xml(
    invoice,
    {
      name: settings.companyName,
      nip: settings.nip,
      street: settings.street,
      postalCode: settings.postalCode,
      city: settings.city,
    },
    {
      name: customer.name,
      nip: customer.nip,
      street: customer.street,
      postalCode: customer.postalCode,
      city: customer.city,
    }
  );

  // 2. Walidacja XSD FA(3)
  const validation = await validateFa3Xml(xml);
  if (!validation.valid) {
    return badRequest(
      `Faktura nie przeszła oficjalnej walidacji schematu FA(3): ${validation.errors.map((e) => e.message).join("; ")}`,
      422
    );
  }

  // 3. Wysłanie do KSeF
  const env = (settings.ksefEnvironment ?? "TEST") as KsefEnvironment;
  if (env === "PROD" && (!isKsefProdEnabled() || data.confirmProductionSend !== true)) {
    return badRequest("Wysyłka do KSeF PROD jest wyłączona. Wymagane są ALLOW_KSEF_PROD=true oraz drugie jawne potwierdzenie.", 409);
  }
  const client = new KsefClient(env);

  try {
    const token = decryptKsefToken(settings.ksefToken);
    if (!token) return badRequest("Brak skonfigurowanego tokena KSeF.", 409);
    const result = await client.submitInvoiceFlow(settings.nip, token, xml);

    await db
      .update(invoices)
      .set({
        ksefStatus: "submitted",
        ksefReference: result.invoiceReferenceNumber,
        updatedAt: new Date(),
      })
      .where(eq(invoices.id, invoice.id));

    await db.insert(auditLogs).values({
      actorId: user.id,
      action: "ksef.invoice_submitted",
      entityType: "invoice",
      entityId: invoice.id,
      metadata: {
        environment: env,
        invoiceReference: result.invoiceReferenceNumber,
        sessionReference: result.sessionReferenceNumber,
      },
    });

    return Response.json({
      success: true,
      message: `Faktura została przesłana do KSeF (${env}). Trwa przetwarzanie dokumentu.`,
      invoiceReferenceNumber: result.invoiceReferenceNumber,
      sessionReferenceNumber: result.sessionReferenceNumber,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Błąd komunikacji z KSeF";
    const isDuplicate = message.toLowerCase().includes("duplikat");
    await db.insert(auditLogs).values({
      actorId: user.id,
      action: "ksef.send_error",
      entityType: "invoice",
      entityId: invoice.id,
      metadata: { error: message, isDuplicate },
    });

    if (isDuplicate) {
      return Response.json({
        code: "KSEF_DUPLICATE",
        blocked: true,
        message:
          "Faktura została odrzucona przez KSeF jako duplikat. KSeF wykrywa duplikaty na podstawie zawartości XML, a nie tylko numeru faktury. Aby wysłać nową fakturę: 1) Zmień numer faktury, 2) Zmień kwotę lub datę, 3) Zatwierdź ponownie, 4) Wyślij ponownie.",
        suggestion: "Utwórz nową fakturę z różnymi danymi (inna kwota, data lub kontrahent).",
      },
      { status: 409 }
    );
    }

    return badRequest(`Błąd podczas wysyłki do KSeF: ${message}`, 502);
  }
}

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, companySettings, services } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { isValidPolishNip } from "@/lib/money";
import { encryptKsefToken, isKsefProdEnabled, toPublicCompanySettings } from "@/lib/ksef-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();

  await db.insert(companySettings).values({ id: 1 }).onConflictDoNothing();
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);

  return Response.json({
    onboardingCompleted: settings?.onboardingCompleted ?? false,
    settings: settings ? toPublicCompanySettings(settings) : settings,
  });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return badRequest("Nieprawidłowy format danych JSON.");
  }

  const companyName = String(body.companyName ?? "").trim().slice(0, 180);
  const nip = String(body.nip ?? "").replace(/[\s-]/g, "").slice(0, 10);
  const street = String(body.street ?? "").trim().slice(0, 180);
  const postalCode = String(body.postalCode ?? "").trim().slice(0, 12);
  const city = String(body.city ?? "").trim().slice(0, 100);
  const bankAccount = String(body.bankAccount ?? "").replace(/[\s-]/g, "").slice(0, 34);
  const defaultPaymentDays = Number(body.defaultPaymentDays ?? 14);

  // PIT & VAT - niezależne pola
  const incomeTaxForm = String(body.incomeTaxForm ?? "SCALE").toUpperCase();
  const rawVatStatus = String(body.vatStatus ?? "UNKNOWN").toUpperCase();
  const vatStatus = rawVatStatus === "ACTIVE" ? "ACTIVE" : rawVatStatus === "EXEMPT" ? "EXEMPT" : "UNKNOWN";
  
  const vatExemptionType = body.vatExemptionType ? String(body.vatExemptionType).trim().slice(0, 50) : null;
  const vatExemptionBasis = body.vatExemptionBasis ? String(body.vatExemptionBasis).trim().slice(0, 500) : null;
  const vatExemptionDescription = body.vatExemptionDescription ? String(body.vatExemptionDescription).trim().slice(0, 500) : null;
  const vatUeStatus = String(body.vatUeStatus ?? "INACTIVE").toUpperCase();

  const ksefEnvironment = String(body.ksefEnvironment ?? "TEST").toUpperCase();
  const ksefToken = typeof body.ksefToken === "string" ? body.ksefToken.trim() : null;

  // Walidacje
  if (!companyName) {
    return badRequest("Podaj nazwę firmy.");
  }
  if (!nip || !isValidPolishNip(nip)) {
    return badRequest("Podaj prawidłowy 10-cyfrowy NIP firmy z poprawną sumą kontrolną.");
  }
  if (!street || !postalCode || !city) {
    return badRequest("Uzupełnij pełny adres rejestrowy działalności (wymóg formalny KSeF FA(3)).");
  }
  if (!["SCALE", "LINEAR", "LUMP_SUM"].includes(incomeTaxForm)) {
    return badRequest("Nieprawidłowa forma opodatkowania PIT (wybierz SCALE, LINEAR lub LUMP_SUM).");
  }
  if (!["ACTIVE", "EXEMPT", "UNKNOWN"].includes(vatStatus)) {
    return badRequest("Nieprawidłowy status VAT (wybierz ACTIVE, EXEMPT lub UNKNOWN).");
  }
  if (vatStatus === "EXEMPT" && (!vatExemptionBasis || vatExemptionBasis.length < 5)) {
    return badRequest("Dla zwolnienia z VAT wskaż podstawę prawną zwolnienia.");
  }
  if (bankAccount && !/^(?:PL)?\d{26}$/.test(bankAccount)) {
    return badRequest("Numer rachunku bankowego powinien zawierać 26 cyfr (opcjonalnie z prefiksem PL).");
  }
  if (!["TEST", "DEMO", "PROD"].includes(ksefEnvironment)) {
    return badRequest("Wybierz prawidłowe środowisko KSeF (TEST, DEMO lub PROD).");
  }
  if (ksefEnvironment === "PROD" && (!isKsefProdEnabled() || body.confirmProductionActivation !== true)) {
    return badRequest("KSeF PROD jest wyłączony. Wymagane są ALLOW_KSEF_PROD=true oraz jawne potwierdzenie aktywacji.", 409);
  }

  // Wstępne usługi z kroku 4
  const initialServices = Array.isArray(body.initialServices) ? body.initialServices : [];
  const [existingSettings] = await db.select({ ksefToken: companySettings.ksefToken }).from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const storedKsefToken = ksefToken ? encryptKsefToken(ksefToken) : existingSettings?.ksefToken ?? null;

  const result = await db.transaction(async (tx) => {
    // 1. Zapis konfiguracji firmy
    const [savedSettings] = await tx
      .insert(companySettings)
      .values({
        id: 1,
        companyName,
        nip,
        street,
        postalCode,
        city,
        bankAccount: bankAccount || null,
        incomeTaxForm,
        vatStatus,
        vatExemptionType: vatStatus === "EXEMPT" ? vatExemptionType : null,
        vatExemptionBasis: vatStatus === "EXEMPT" ? vatExemptionBasis : null,
        vatExemptionDescription: vatStatus === "EXEMPT" ? vatExemptionDescription : null,
        vatUeStatus: ["ACTIVE", "INACTIVE"].includes(vatUeStatus) ? vatUeStatus : "INACTIVE",
        ksefEnvironment,
        ksefToken: storedKsefToken,
        defaultPaymentDays: Number.isInteger(defaultPaymentDays) ? defaultPaymentDays : 14,
        onboardingCompleted: true,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: companySettings.id,
        set: {
          companyName,
          nip,
          street,
          postalCode,
          city,
          bankAccount: bankAccount || null,
          incomeTaxForm,
          vatStatus,
          vatExemptionType: vatStatus === "EXEMPT" ? vatExemptionType : null,
          vatExemptionBasis: vatStatus === "EXEMPT" ? vatExemptionBasis : null,
          vatExemptionDescription: vatStatus === "EXEMPT" ? vatExemptionDescription : null,
          vatUeStatus: ["ACTIVE", "INACTIVE"].includes(vatUeStatus) ? vatUeStatus : "INACTIVE",
          ksefEnvironment,
          ksefToken: storedKsefToken,
          defaultPaymentDays: Number.isInteger(defaultPaymentDays) ? defaultPaymentDays : 14,
          onboardingCompleted: true,
          updatedAt: new Date(),
        },
      })
      .returning();

    // 2. Dodanie wstępnych usług jeśli podano (stawka VAT usługi jest niezależna od PIT)
    for (const s of initialServices) {
      if (typeof s === "object" && s !== null) {
        const item = s as Record<string, unknown>;
        const name = String(item.name ?? "").trim().slice(0, 180);
        const netPrice = String(item.netPrice ?? "").replace(",", ".").trim();
        const unit = String(item.unit ?? "usł.").trim().slice(0, 32);
        // Stawka VAT usługi wybierana w kroku 4 lub domyślnie 23%
        const vatRate = vatStatus === "EXEMPT" ? 0 : Number(item.vatRate ?? 23);

        if (name && netPrice && !Number.isNaN(Number(netPrice))) {
          await tx.insert(services).values({
            name,
            unit: unit || "usł.",
            netPrice,
            vatRate,
            active: true,
          });
        }
      }
    }

    // 3. Wpis w audit log
    await tx.insert(auditLogs).values({
      actorId: user.id,
        action: ksefEnvironment === "PROD" ? "company.ksef_prod_activated" : "company.onboarding_completed",
      entityType: "company",
      entityId: "1",
      metadata: {
        incomeTaxForm,
        vatStatus,
        nip,
        ksefEnvironment,
        servicesCount: initialServices.length,
      },
    });

    return savedSettings;
  });

  return Response.json({
    success: true,
    message: "Profil firmy został pomyślnie skonfigurowany!",
    settings: toPublicCompanySettings(result),
  });
}


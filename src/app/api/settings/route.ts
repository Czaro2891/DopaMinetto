import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companySettings } from "@/db/schema";
import { apiUser, audit, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { isValidPolishNip } from "@/lib/money";
import { encryptKsefToken, isKsefProdEnabled, toPublicCompanySettings } from "@/lib/ksef-config";

export const dynamic = "force-dynamic";

async function ensureSettings() {
  await db.insert(companySettings).values({ id: 1 }).onConflictDoNothing();
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  return settings;
}

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const settings = await ensureSettings();
  return Response.json(toPublicCompanySettings(settings), { headers: { "Cache-Control": "no-store" } });
}

export async function PUT(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  let data: Record<string, unknown>;
  try { data = await request.json() as Record<string, unknown>; } catch { return badRequest("Nieprawidłowy format danych."); }
  const current = await ensureSettings();
  const textField = (key: string, max: number) => typeof data[key] === "string" ? String(data[key]).trim().slice(0, max) : current?.[key as keyof typeof current] ?? null;

  const companyName = String(textField("companyName", 180) ?? "");
  const nipValue = String(textField("nip", 20) ?? "").replace(/[\s-]/g, "");
  const street = String(textField("street", 180) ?? "");
  const postalCode = String(textField("postalCode", 12) ?? "");
  const city = String(textField("city", 100) ?? "");

  // PIT & VAT - niezależne pola
  const incomeTaxForm = data.incomeTaxForm !== undefined 
    ? String(data.incomeTaxForm).toUpperCase() 
    : current?.incomeTaxForm ?? "SCALE";

  const rawVat = data.vatStatus !== undefined 
    ? String(data.vatStatus).toUpperCase() 
    : current?.vatStatus ?? "UNKNOWN";
  const vatStatus = rawVat === "ACTIVE" || rawVat === "active" 
    ? "ACTIVE" 
    : rawVat === "EXEMPT" || rawVat === "exempt" 
    ? "EXEMPT" 
    : "UNKNOWN";

  const vatExemptionType = data.vatExemptionType !== undefined 
    ? (data.vatExemptionType ? String(data.vatExemptionType).trim().slice(0, 50) : null)
    : current?.vatExemptionType ?? null;

  const vatExemptionBasis = data.vatExemptionBasis !== undefined
    ? (data.vatExemptionBasis ? String(data.vatExemptionBasis).trim().slice(0, 500) : null)
    : current?.vatExemptionBasis ?? null;

  const vatExemptionDescription = data.vatExemptionDescription !== undefined
    ? (data.vatExemptionDescription ? String(data.vatExemptionDescription).trim().slice(0, 500) : null)
    : current?.vatExemptionDescription ?? null;

  const rawVatUe = data.vatUeStatus !== undefined ? String(data.vatUeStatus).toUpperCase() : current?.vatUeStatus ?? "INACTIVE";
  const vatUeStatus = ["ACTIVE", "INACTIVE"].includes(rawVatUe) ? rawVatUe : "INACTIVE";

  const ksefEnvironment = data.ksefEnvironment === undefined ? current?.ksefEnvironment ?? "TEST" : String(data.ksefEnvironment).toUpperCase();
  const submittedKsefToken = typeof data.ksefToken === "string" ? data.ksefToken.trim() : null;
  const clearKsefToken = data.clearKsefToken === true;
  const bankAccount = String(textField("bankAccount", 34) ?? "").replace(/[\s-]/g, "");
  const defaultPaymentDays = data.defaultPaymentDays !== undefined ? Number(data.defaultPaymentDays) : current?.defaultPaymentDays ?? 14;
  const onboardingCompleted = data.onboardingCompleted !== undefined ? Boolean(data.onboardingCompleted) : current?.onboardingCompleted ?? false;

  if (!companyName && vatStatus !== "UNKNOWN") return badRequest("Uzupełnij nazwę firmy przed potwierdzeniem VAT.");
  if (nipValue && !isValidPolishNip(nipValue)) return badRequest("Nieprawidłowy NIP firmy.");
  if (!["SCALE", "LINEAR", "LUMP_SUM"].includes(incomeTaxForm)) return badRequest("Nieprawidłowa forma PIT (wybierz SCALE, LINEAR lub LUMP_SUM).");
  if (!["UNKNOWN", "ACTIVE", "EXEMPT"].includes(vatStatus)) return badRequest("Nieprawidłowy status VAT.");
  if (!['TEST', 'DEMO', 'PROD'].includes(ksefEnvironment)) return badRequest("Wybierz środowisko TEST, DEMO lub PROD.");
  if (ksefEnvironment === "PROD" && (!isKsefProdEnabled() || data.confirmProductionActivation !== true)) {
    return badRequest("KSeF PROD jest wyłączony. Wymagane są ALLOW_KSEF_PROD=true oraz jawne potwierdzenie aktywacji.", 409);
  }
  if (clearKsefToken && submittedKsefToken) return badRequest("Nie można jednocześnie usunąć i zapisać tokena KSeF.");
  if (bankAccount && !/^(?:PL)?\d{26}$/.test(bankAccount)) return badRequest("Numer rachunku powinien zawierać 26 cyfr, opcjonalnie z prefiksem PL.");
  if (vatStatus !== "UNKNOWN") {
    if (!nipValue || !street || !postalCode || !city) return badRequest("Do potwierdzenia statusu VAT potrzebne są NIP oraz kompletny adres firmy.");
    if (vatStatus === "EXEMPT" && (!vatExemptionBasis || vatExemptionBasis.length < 5)) return badRequest("Dla zwolnienia z VAT podaj potwierdzoną podstawę prawną.");
  }

  const [saved] = await db.update(companySettings).set({
    companyName,
    nip: nipValue || null,
    street: street || null,
    postalCode: postalCode || null,
    city: city || null,
    bankAccount: bankAccount || null,
    incomeTaxForm,
    vatStatus,
    vatExemptionType: vatStatus === "EXEMPT" ? vatExemptionType : null,
    vatExemptionBasis: vatStatus === "EXEMPT" ? vatExemptionBasis : null,
    vatExemptionDescription: vatStatus === "EXEMPT" ? vatExemptionDescription : null,
    vatUeStatus,
    ksefEnvironment,
    ksefToken: clearKsefToken ? null : submittedKsefToken ? encryptKsefToken(submittedKsefToken) : current?.ksefToken ?? null,
    defaultPaymentDays: Number.isInteger(defaultPaymentDays) ? defaultPaymentDays : 14,
    onboardingCompleted,
    updatedAt: new Date(),
  }).where(eq(companySettings.id, 1)).returning();
  await audit(user.id, ksefEnvironment === "PROD" ? "company.ksef_prod_activated" : "company.settings_updated", "company", "1", { incomeTaxForm, vatStatus, ksefEnvironment });
  return Response.json(toPublicCompanySettings(saved), { headers: { "Cache-Control": "no-store" } });
}

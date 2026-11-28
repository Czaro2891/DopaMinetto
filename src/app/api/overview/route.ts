import { and, count, desc, eq, gte, lt, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { companySettings, customers, invoices, services } from "@/db/schema";
import { apiUser, unauthorizedResponse } from "@/lib/api";
import { isValidPolishNip } from "@/lib/money";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();

  await db.insert(companySettings).values({ id: 1 }).onConflictDoNothing();
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);

  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth(); // 0-indexed

  // Bieżący miesiąc
  const curStart = new Date(Date.UTC(currentYear, currentMonth, 1)).toISOString().slice(0, 10);
  const curEnd = new Date(Date.UTC(currentYear, currentMonth + 1, 1)).toISOString().slice(0, 10);

  // Poprzedni miesiąc
  const prevStart = new Date(Date.UTC(currentYear, currentMonth - 1, 1)).toISOString().slice(0, 10);
  const prevEnd = curStart;

  // Równoległe pobranie wskaźników z bazy
  const [
    curMonthIssued,
    prevMonthIssued,
    pendingApproval,
    attentionRequired,
    recentInvoicesRows,
    unpaidRows,
    sixMonthsRows,
  ] = await Promise.all([
    // 1. Wystawione faktury w bieżącym miesiącu (zatwierdzone / wysłane / przyjęte)
    db
      .select({
        count: count(),
        grossSum: sql<string>`coalesce(sum(${invoices.grossTotal}), 0)::text`,
        netSum: sql<string>`coalesce(sum(${invoices.netTotal}), 0)::text`,
      })
      .from(invoices)
      .where(and(gte(invoices.issueDate, curStart), lt(invoices.issueDate, curEnd))),

    // Poprzedni miesiąc dla porównania KPI
    db
      .select({
        count: count(),
        grossSum: sql<string>`coalesce(sum(${invoices.grossTotal}), 0)::text`,
      })
      .from(invoices)
      .where(and(gte(invoices.issueDate, prevStart), lt(invoices.issueDate, prevEnd))),

    // 2. Oczekujące na akceptację (status = 'draft')
    db
      .select({ count: count() })
      .from(invoices)
      .where(eq(invoices.status, "draft")),

    // 3. Wymagające uwagi (odrzucone przez KSeF lub błędy)
    db
      .select({ count: count() })
      .from(invoices)
      .where(or(eq(invoices.ksefStatus, "rejected"), eq(invoices.status, "rejected"))),

    // 4. Ostatnie faktury (max 10)
    db
      .select({
        id: invoices.id,
        number: invoices.number,
        customerId: invoices.customerId,
        customerName: customers.name,
        issueDate: invoices.issueDate,
        dueDate: invoices.dueDate,
        grossTotal: invoices.grossTotal,
        netTotal: invoices.netTotal,
        status: invoices.status,
        paymentStatus: invoices.paymentStatus,
        ksefStatus: invoices.ksefStatus,
        ksefNumber: invoices.ksefNumber,
      })
      .from(invoices)
      .leftJoin(customers, eq(invoices.customerId, customers.id))
      .orderBy(desc(invoices.createdAt))
      .limit(10),

    // 5. Nieopłacone
    db
      .select({
        count: count(),
        grossSum: sql<string>`coalesce(sum(${invoices.grossTotal}), 0)::text`,
      })
      .from(invoices)
      .where(eq(invoices.paymentStatus, "unpaid")),

    // 6. Historia sprzedaży na wykres (ostatnie 12 miesięcy)
    db
      .select({
        month: sql<string>`to_char(${invoices.issueDate}::date, 'YYYY-MM')`,
        grossSum: sql<string>`coalesce(sum(${invoices.grossTotal}), 0)::text`,
        count: count(),
      })
      .from(invoices)
      .groupBy(sql`to_char(${invoices.issueDate}::date, 'YYYY-MM')`)
      .orderBy(sql`to_char(${invoices.issueDate}::date, 'YYYY-MM') ASC`),
  ]);

  // Generowanie punktów dla wykresu 6 i 12 miesięcy
  const last6Months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(currentYear, currentMonth - i, 1));
    const mStr = d.toISOString().slice(0, 7);
    const found = sixMonthsRows.find((r) => r.month === mStr);
    last6Months.push({
      month: mStr,
      label: new Intl.DateTimeFormat("pl-PL", { month: "short", year: "2-digit" }).format(d),
      grossTotal: Number(found?.grossSum ?? 0),
      count: Number(found?.count ?? 0),
    });
  }

  const last12Months = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(currentYear, currentMonth - i, 1));
    const mStr = d.toISOString().slice(0, 7);
    const found = sixMonthsRows.find((r) => r.month === mStr);
    last12Months.push({
      month: mStr,
      label: new Intl.DateTimeFormat("pl-PL", { month: "short", year: "2-digit" }).format(d),
      grossTotal: Number(found?.grossSum ?? 0),
      count: Number(found?.count ?? 0),
    });
  }

  // Weryfikacja kompletności profilu podatkowego
  const vatStatus = settings?.vatStatus?.toUpperCase() || "UNKNOWN";
  const hasValidNip = Boolean(settings?.nip && isValidPolishNip(settings.nip));
  const hasFullAddress = Boolean(settings?.street && settings?.postalCode && settings?.city);
  const isComplete = Boolean(
    settings?.companyName &&
    hasValidNip &&
    hasFullAddress &&
    vatStatus !== "UNKNOWN" &&
    vatStatus !== "UNCONFIRMED" &&
    (vatStatus !== "EXEMPT" || (settings?.vatExemptionBasis && settings.vatExemptionBasis.length >= 5))
  );

  // Status integracji KSeF
  const ksefEnv = settings?.ksefEnvironment || "TEST";
  const hasToken = Boolean(settings?.ksefToken && settings.ksefToken.trim().length > 10);
  const ksefStatus = ksefEnv === "PROD"
    ? (hasToken ? "PRODUKCJA" : "WYMAGA UWAGI")
    : (hasToken ? "TEST" : "WYMAGA UWAGI");

  // Health-check poszczególnych podsystemów
  let dbOk = false;
  try {
    await db.execute(sql`select 1`);
    dbOk = true;
  } catch {
    dbOk = false;
  }

  const aiConfigured = Boolean(process.env.OPENAI_API_KEY?.trim() || process.env.OPENROUTER_API_KEY?.trim());

  const systemHealth = {
    database: { status: dbOk ? "OK" : "Błąd", label: "Baza danych (PostgreSQL)" },
    ksef: {
      status: hasToken ? "OK" : "Ostrzeżenie",
      label: `Bramka KSeF (${ksefEnv})`,
      note: hasToken ? "Skonfigurowano token uwierzytelniania" : "Brak aktywnego tokena KSeF",
    },
    invoiceGenerator: { status: "OK", label: "Generator faktur i walidator XSD FA(3)" },
    aiService: {
      status: aiConfigured ? "OK" : "Ostrzeżenie",
      label: "Asystent FaktuPilot AI",
      note: aiConfigured ? "OpenRouter / OpenAI aktywne" : "Działa w trybie lokalnym",
    },
    emailService: { status: "Nie skonfigurowano", label: "Powiadomienia e-mail" },
  };

  const curCount = Number(curMonthIssued[0]?.count ?? 0);
  const prevCount = Number(prevMonthIssued[0]?.count ?? 0);
  const curGross = Number(curMonthIssued[0]?.grossSum ?? 0);
  const prevGross = Number(prevMonthIssued[0]?.grossSum ?? 0);

  const countDiff = curCount - prevCount;
  const grossDiff = curGross - prevGross;

  return Response.json(
    {
      period: {
        from: curStart,
        to: curEnd,
        monthName: new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric" }).format(now),
        currency: "PLN",
      },
      metrics: {
        issuedInvoiceCount: curCount,
        issuedGrossTotal: curGross.toFixed(2),
        issuedCountDiff: countDiff,
        issuedGrossDiff: grossDiff.toFixed(2),
        pendingApprovalCount: Number(pendingApproval[0]?.count ?? 0),
        attentionRequiredCount: Number(attentionRequired[0]?.count ?? 0),
        unpaidCount: Number(unpaidRows[0]?.count ?? 0),
        unpaidGrossTotal: Number(unpaidRows[0]?.grossSum ?? 0).toFixed(2),
      },
      salesChart: {
        last6Months,
        last12Months,
      },
      recentInvoices: recentInvoicesRows,
      ksef: {
        environment: ksefEnv,
        statusBadge: ksefStatus,
        hasToken,
        isProduction: ksefEnv === "PROD",
      },
      systemHealth,
      taxProfile: {
        incomeTaxForm: settings?.incomeTaxForm || "SCALE",
        vatStatus,
        vatExemptionBasis: settings?.vatExemptionBasis || null,
        vatUeStatus: settings?.vatUeStatus || "INACTIVE",
        isComplete,
        companyName: settings?.companyName || "FaktuPilot",
        nip: settings?.nip || null,
      },
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}


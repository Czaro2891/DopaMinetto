import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, companySettings, customers, invoices } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { calculateInvoiceLines, isValidPolishNip, type DraftLineInput } from "@/lib/money";

export const dynamic = "force-dynamic";

const isDate = (value: unknown): value is string => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime());
const plusDays = (date: string, days: number) => {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  const [row] = await db.select({ invoice: invoices, customer: customers }).from(invoices).leftJoin(customers, eq(invoices.customerId, customers.id)).where(eq(invoices.id, id)).limit(1);
  if (!row) return badRequest("Nie znaleziono faktury.", 404);
  return Response.json(row, { headers: { "Cache-Control": "no-store" } });
}

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  let data: Record<string, unknown>;
  try { data = await request.json() as Record<string, unknown>; } catch { return badRequest("Nieprawidłowy format danych."); }
  const action = data.action;

  if (action === "update_draft") {
    const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!invoice) return badRequest("Nie znaleziono faktury.", 404);
    if (invoice.status !== "draft" || invoice.ksefStatus !== "not_started") return badRequest("Edytować można wyłącznie niezatwierdzony szkic.", 409);
    const customerId = typeof data.customerId === "string" ? data.customerId : "";
    const issueDate = isDate(data.issueDate) ? data.issueDate : "";
    const saleDate = isDate(data.saleDate) ? data.saleDate : "";
    const paymentDays = Number(data.paymentDays);
    if (!customerId || !issueDate || !saleDate || !Number.isInteger(paymentDays) || paymentDays < 0 || paymentDays > 365 || !Array.isArray(data.items)) return badRequest("Uzupełnij poprawnie dane szkicu.");
    const [customer] = await db.select({ id: customers.id }).from(customers).where(eq(customers.id, customerId)).limit(1);
    if (!customer) return badRequest("Nie znaleziono kontrahenta.", 404);
    let totals: ReturnType<typeof calculateInvoiceLines>;
    try { totals = calculateInvoiceLines(data.items as DraftLineInput[]); } catch (error) { return badRequest(error instanceof Error ? error.message : "Nieprawidłowe pozycje faktury."); }
    const note = typeof data.note === "string" ? data.note.trim().slice(0, 2000) : null;
    const [saved] = await db.update(invoices).set({ customerId, issueDate, saleDate, dueDate: plusDays(issueDate, paymentDays), paymentDays, items: totals.lines, netTotal: totals.netTotal, vatTotal: totals.vatTotal, grossTotal: totals.grossTotal, note, updatedAt: new Date() }).where(eq(invoices.id, id)).returning();
    await db.insert(auditLogs).values({ actorId: user.id, action: "invoice.draft_updated", entityType: "invoice", entityId: id, metadata: { number: invoice.number, grossTotal: saved.grossTotal } });
    return Response.json(saved);
  }

  if (action === "approve") {
    const result = await db.transaction(async (tx) => {
      const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id)).limit(1);
      if (!invoice) return { error: "Nie znaleziono faktury.", status: 404 };
      if (invoice.status !== "draft") return { error: "Można zatwierdzić wyłącznie szkic.", status: 409 };
      const [settings] = await tx.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
      const vatStatus = settings?.vatStatus?.toUpperCase();
      if (!settings || !vatStatus || vatStatus === "UNKNOWN" || vatStatus === "UNCONFIRMED") {
        return { error: "Status podatnika VAT nie został potwierdzony. Przed zatwierdzeniem faktury potwierdź status VAT w Ustawieniach profilu.", status: 409 };
      }
      if (!settings.companyName || !settings.nip || !isValidPolishNip(settings.nip) || !settings.street || !settings.postalCode || !settings.city) {
        return { error: "Uzupełnij poprawny NIP i pełny adres firmy przed zatwierdzeniem.", status: 409 };
      }
      if (vatStatus === "EXEMPT") {
        if (!settings.vatExemptionBasis || settings.vatExemptionBasis.trim().length < 5) {
          return { error: "Brak wskazanej podstawy prawnej zwolnienia z VAT w profilu firmy.", status: 409 };
        }
        if (invoice.items.some((item) => item.vatRate !== 0)) {
          return { error: "Podatnik zwolniony z VAT może wystawiać wyłącznie faktury ze stawką zwolnioną (0% / zw).", status: 409 };
        }
      }
      if (vatStatus === "ACTIVE" && invoice.items.some((item) => item.vatRate === 0)) {
        return { error: "Pozycje 0% wymagają odrębnej podstawy podatkowej; zatwierdzanie zostało zablokowane.", status: 409 };
      }
      const [saved] = await tx.update(invoices).set({ status: "approved", approvedAt: new Date(), updatedAt: new Date() }).where(eq(invoices.id, id)).returning();
      await tx.insert(auditLogs).values({ actorId: user.id, action: "invoice.approved", entityType: "invoice", entityId: id, metadata: { number: invoice.number } });
      return { invoice: saved };
    });
    if ("error" in result) return badRequest(String(result.error ?? "Nie udało się zatwierdzić faktury."), Number(result.status ?? 409));
    return Response.json(result.invoice);
  }

  if (action === "mark_paid") {
    const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
    if (!invoice) return badRequest("Nie znaleziono faktury.", 404);
    if (!["approved", "sent"].includes(invoice.status)) return badRequest("Najpierw zatwierdź fakturę.", 409);
    const [saved] = await db.update(invoices).set({ paymentStatus: "paid", updatedAt: new Date() }).where(eq(invoices.id, id)).returning();
    await db.insert(auditLogs).values({ actorId: user.id, action: "invoice.marked_paid", entityType: "invoice", entityId: id, metadata: { number: invoice.number } });
    return Response.json(saved);
  }

  return badRequest("Nieobsługiwana zmiana faktury.");
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  const [invoice] = await db.select().from(invoices).where(eq(invoices.id, id)).limit(1);
  if (!invoice) return badRequest("Nie znaleziono faktury.", 404);
  if (invoice.status !== "draft" || invoice.ksefStatus !== "not_started") return badRequest("Usunąć można wyłącznie niezatwierdzony szkic.", 409);
  await db.delete(invoices).where(eq(invoices.id, id));
  await db.insert(auditLogs).values({ actorId: user.id, action: "invoice.draft_deleted", entityType: "invoice", entityId: id, metadata: { number: invoice.number } });
  return Response.json({ ok: true });
}

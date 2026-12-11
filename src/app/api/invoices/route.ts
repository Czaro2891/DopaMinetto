import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, companySettings, customers, invoiceSequences, invoices } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { calculateInvoiceLines, type DraftLineInput } from "@/lib/money";

export const dynamic = "force-dynamic";

const isDate = (value: unknown): value is string => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};
const plusDays = (date: string, days: number) => {
  const next = new Date(`${date}T00:00:00.000Z`);
  next.setUTCDate(next.getUTCDate() + days);
  return next.toISOString().slice(0, 10);
};

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const rows = await db.select({
    id: invoices.id,
    number: invoices.number,
    customerId: invoices.customerId,
    customerName: customers.name,
    issueDate: invoices.issueDate,
    saleDate: invoices.saleDate,
    dueDate: invoices.dueDate,
    status: invoices.status,
    paymentStatus: invoices.paymentStatus,
    netTotal: invoices.netTotal,
    vatTotal: invoices.vatTotal,
    grossTotal: invoices.grossTotal,
    ksefStatus: invoices.ksefStatus,
    ksefNumber: invoices.ksefNumber,
    createdAt: invoices.createdAt,
  }).from(invoices).leftJoin(customers, eq(invoices.customerId, customers.id)).orderBy(desc(invoices.createdAt)).limit(500);
  return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  let data: Record<string, unknown>;
  try { data = await request.json() as Record<string, unknown>; } catch { return badRequest("Nieprawidłowy format danych."); }

  const customerId = typeof data.customerId === "string" ? data.customerId : "";
  const issueDate = isDate(data.issueDate) ? data.issueDate : new Date().toISOString().slice(0, 10);
  const saleDate = isDate(data.saleDate) ? data.saleDate : issueDate;
  const paymentDays = Number(data.paymentDays ?? 14);
  const key = typeof data.idempotencyKey === "string" ? data.idempotencyKey : "";
  const recoveryNumber = typeof data.recoveryNumber === "string" ? data.recoveryNumber.trim() : "";
  if (!/^[A-Za-z0-9-]{16,64}$/.test(key)) return badRequest("Brak prawidłowego klucza operacji. Odśwież formularz.");
  if (!customerId) return badRequest("Wybierz kontrahenta.");
  if (!Number.isInteger(paymentDays) || paymentDays < 0 || paymentDays > 365) return badRequest("Termin płatności musi wynosić od 0 do 365 dni.");
  if (!Array.isArray(data.items)) return badRequest("Dodaj co najmniej jedną pozycję.");
  if (recoveryNumber && !/^\d{3,4}\/20\d{2}$/.test(recoveryNumber)) return badRequest("Numer odtwarzanego szkicu ma nieprawidłowy format.");

  const [customer] = await db.select({ id: customers.id }).from(customers).where(eq(customers.id, customerId)).limit(1);
  if (!customer) return badRequest("Nie znaleziono kontrahenta.", 404);
  let totals: ReturnType<typeof calculateInvoiceLines>;
  try { totals = calculateInvoiceLines(data.items as DraftLineInput[]); } catch (error) {
    return badRequest(error instanceof Error ? error.message : "Nieprawidłowe pozycje faktury.");
  }
  const note = typeof data.note === "string" ? data.note.trim().slice(0, 2000) : null;
  const dueDate = plusDays(issueDate, paymentDays);
  const year = Number(issueDate.slice(0, 4));

  try {
    const created = await db.transaction(async (tx) => {
      const [existing] = await tx.select().from(invoices).where(eq(invoices.idempotencyKey, key)).limit(1);
      if (existing) return { invoice: existing, duplicate: true };

      let invoiceNumber: string;
      if (recoveryNumber) {
        const [occupied] = await tx.select({ id: invoices.id }).from(invoices).where(eq(invoices.number, recoveryNumber)).limit(1);
        if (occupied) throw new Error("Ten numer jest już używany.");
        const deletions = await tx.select({ metadata: auditLogs.metadata }).from(auditLogs).where(and(eq(auditLogs.action, "invoice.draft_deleted"), eq(auditLogs.entityType, "invoice"))).orderBy(desc(auditLogs.createdAt)).limit(200);
        if (!deletions.some((entry) => entry.metadata.number === recoveryNumber)) throw new Error("Można odtworzyć wyłącznie numer wcześniej usuniętego szkicu.");
        invoiceNumber = recoveryNumber;
      } else {
        const [sequence] = await tx.insert(invoiceSequences).values({ year, nextNumber: 2 })
          .onConflictDoUpdate({ target: invoiceSequences.year, set: { nextNumber: sql`${invoiceSequences.nextNumber} + 1` } })
          .returning({ next: invoiceSequences.nextNumber });
        if (!sequence) throw new Error("Nie udało się przydzielić numeru faktury.");
        invoiceNumber = `${String(sequence.next - 1).padStart(3, "0")}/${year}`;
      }
      const [invoice] = await tx.insert(invoices).values({
        number: invoiceNumber,
        customerId,
        issueDate,
        saleDate,
        dueDate,
        paymentDays,
        status: "draft",
        paymentStatus: "unpaid",
        netTotal: totals.netTotal,
        vatTotal: totals.vatTotal,
        grossTotal: totals.grossTotal,
        items: totals.lines,
        note,
        idempotencyKey: key,
        createdBy: user.id,
      }).onConflictDoNothing({ target: invoices.idempotencyKey }).returning();
      if (!invoice) {
        const [duplicate] = await tx.select().from(invoices).where(eq(invoices.idempotencyKey, key)).limit(1);
        if (!duplicate) throw new Error("Nie udało się zapisać szkicu.");
        return { invoice: duplicate, duplicate: true };
      }
      await tx.insert(auditLogs).values({ actorId: user.id, action: recoveryNumber ? "invoice.draft_restored" : "invoice.draft_created", entityType: "invoice", entityId: invoice.id, metadata: { number: invoice.number, grossTotal: invoice.grossTotal } });
      return { invoice, duplicate: false };
    });
    return Response.json(created.invoice, { status: created.duplicate ? 200 : 201 });
  } catch {
    return badRequest("Nie udało się utworzyć szkicu faktury. Spróbuj ponownie.", 500);
  }
}

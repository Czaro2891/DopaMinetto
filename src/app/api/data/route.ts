import { count, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { companySettings, customers, invoices, services } from "@/db/schema";
import { apiUser, unauthorizedResponse } from "@/lib/api";
import { toPublicCompanySettings } from "@/lib/ksef-config";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();

  await db.insert(companySettings).values({ id: 1 }).onConflictDoNothing();
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  const [invoiceRows, customerRows, serviceRows, recentInvoices, totals, unpaid, pending] = await Promise.all([
    db.select({ id: invoices.id, number: invoices.number, customerId: invoices.customerId, issueDate: invoices.issueDate, dueDate: invoices.dueDate, status: invoices.status, paymentStatus: invoices.paymentStatus, netTotal: invoices.netTotal, vatTotal: invoices.vatTotal, grossTotal: invoices.grossTotal, ksefStatus: invoices.ksefStatus, ksefNumber: invoices.ksefNumber, createdAt: invoices.createdAt, customerName: customers.name }).from(invoices).leftJoin(customers, eq(invoices.customerId, customers.id)).orderBy(desc(invoices.createdAt)).limit(100),
    db.select().from(customers).orderBy(desc(customers.createdAt)).limit(500),
    db.select().from(services).orderBy(desc(services.createdAt)).limit(500),
    db.select({ total: count(), value: sql<string>`coalesce(sum(${invoices.grossTotal}), 0)::text` }).from(invoices).where(gte(invoices.issueDate, new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().slice(0, 10))),
    db.select({ total: count(), value: sql<string>`coalesce(sum(${invoices.grossTotal}), 0)::text` }).from(invoices),
    db.select({ total: count(), value: sql<string>`coalesce(sum(${invoices.grossTotal}), 0)::text` }).from(invoices).where(eq(invoices.paymentStatus, "unpaid")),
    db.select({ total: count() }).from(invoices).where(eq(invoices.status, "draft")),
  ]);

  return Response.json({
    settings: settings ? toPublicCompanySettings(settings) : settings,
    customers: customerRows,
    services: serviceRows,
    invoices: invoiceRows,
    stats: {
      invoiceCount: Number(totals[0]?.total ?? 0),
      totalSales: totals[0]?.value ?? "0.00",
      salesThisMonth: recentInvoices[0]?.value ?? "0.00",
      salesThisMonthCount: Number(recentInvoices[0]?.total ?? 0),
      unpaidTotal: unpaid[0]?.value ?? "0.00",
      unpaidCount: Number(unpaid[0]?.total ?? 0),
      draftsCount: Number(pending[0]?.total ?? 0),
    },
  }, { headers: { "Cache-Control": "no-store" } });
}

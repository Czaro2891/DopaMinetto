import { and, eq, gte, lt } from "drizzle-orm";
import { db } from "@/db";
import { customers, invoices } from "@/db/schema";
import { apiUser, unauthorizedResponse } from "@/lib/api";

export const dynamic = "force-dynamic";

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+@\-\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const month = new URL(request.url).searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return Response.json({ error: "Okres musi mieć format RRRR-MM." }, { status: 400 });
  const start = `${month}-01`;
  const date = new Date(`${start}T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const end = date.toISOString().slice(0, 10);
  const rows = await db.select({
    number: invoices.number,
    issueDate: invoices.issueDate,
    saleDate: invoices.saleDate,
    dueDate: invoices.dueDate,
    customerName: customers.name,
    customerNip: customers.nip,
    net: invoices.netTotal,
    vat: invoices.vatTotal,
    gross: invoices.grossTotal,
    status: invoices.status,
    paymentStatus: invoices.paymentStatus,
    ksefNumber: invoices.ksefNumber,
  }).from(invoices).leftJoin(customers, eq(invoices.customerId, customers.id)).where(and(gte(invoices.issueDate, start), lt(invoices.issueDate, end)));
  const header = ["Numer faktury", "Data wystawienia", "Data sprzedaży", "Termin płatności", "Kontrahent", "NIP", "Netto PLN", "VAT PLN", "Brutto PLN", "Status", "Płatność", "Numer KSeF"];
  const lines = [header, ...rows.map((row) => [row.number, row.issueDate, row.saleDate, row.dueDate, row.customerName, row.customerNip, row.net, row.vat, row.gross, row.status, row.paymentStatus, row.ksefNumber])];
  const csv = `\uFEFF${lines.map((line) => line.map(csvCell).join(";")).join("\r\n")}`;
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="vattax-zestawienie-${month}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}

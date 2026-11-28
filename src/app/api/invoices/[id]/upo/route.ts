import { eq } from "drizzle-orm";
import { db } from "@/db";
import { invoices } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  const [invoice] = await db.select({ number: invoices.number, ksefUpo: invoices.ksefUpo, ksefNumber: invoices.ksefNumber, ksefStatus: invoices.ksefStatus }).from(invoices).where(eq(invoices.id, id)).limit(1);
  if (!invoice) return badRequest("Nie znaleziono faktury.", 404);
  if (!invoice.ksefUpo || !invoice.ksefNumber) return badRequest("UPO nie jest dostępne: brak potwierdzonego przyjęcia z KSeF.", 409);
  return new Response(invoice.ksefUpo, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="UPO-${invoice.number.replace(/[^A-Za-z0-9-]/g, "-")}.xml"`,
      "Cache-Control": "no-store",
    },
  });
}

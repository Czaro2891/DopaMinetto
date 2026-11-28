import { eq } from "drizzle-orm";
import { db } from "@/db";
import { companySettings, customers, invoices } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { buildFa3Xml } from "@/lib/fa3";
import { validateFa3Xml } from "@/lib/ksef-validator";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  const [row] = await db.select({ invoice: invoices, customer: customers }).from(invoices).leftJoin(customers, eq(invoices.customerId, customers.id)).where(eq(invoices.id, id)).limit(1);
  if (!row || !row.customer) return badRequest("Nie znaleziono faktury lub kontrahenta.", 404);
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!settings || !settings.companyName || !settings.nip || !settings.street || !settings.postalCode || !settings.city) {
    return badRequest("Uzupełnij nazwę, NIP i pełny adres firmy w Ustawieniach, aby przygotować XML.", 409);
  }
  const vatStatus = settings.vatStatus?.toUpperCase();
  if (!vatStatus || vatStatus === "UNKNOWN" || vatStatus === "UNCONFIRMED") {
    return badRequest("Status VAT nie został potwierdzony. Generowanie oficjalnego XML FA(3) pozostaje zablokowane.", 409);
  }
  if (vatStatus === "EXEMPT" && (!settings.vatExemptionBasis || settings.vatExemptionBasis.trim().length < 5)) {
    return badRequest("Brakuje potwierdzonej podstawy zwolnienia z VAT.", 409);
  }

  const xml = buildFa3Xml(row.invoice, {
    name: settings.companyName,
    nip: settings.nip,
    street: settings.street,
    postalCode: settings.postalCode,
    city: settings.city,
  }, {
    name: row.customer.name,
    nip: row.customer.nip,
    street: row.customer.street,
    postalCode: row.customer.postalCode,
    city: row.customer.city,
  });

  const validation = await validateFa3Xml(xml);

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="faktura-${row.invoice.number.replace(/[^A-Za-z0-9-]/g, "-")}.xml"`,
      "Cache-Control": "no-store",
      "X-XML-Validation": validation.valid ? "passed-official-xsd-fa3" : "failed",
    },
  });
}

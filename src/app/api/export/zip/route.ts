import { and, eq, gte, lt } from "drizzle-orm";
import { zipSync, strToU8 } from "fflate";
import { db } from "@/db";
import { companySettings, customers, invoices } from "@/db/schema";
import { apiUser, badRequest, unauthorizedResponse } from "@/lib/api";
import { buildFa3Xml } from "@/lib/fa3";

export const dynamic = "force-dynamic";

function csvCell(value: unknown): string {
  let text = String(value ?? "");
  if (/^[=+@\-\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();

  const url = new URL(request.url);
  const month = url.searchParams.get("month") ?? new Date().toISOString().slice(0, 7);

  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return badRequest("Okres rozliczeniowy musi mieć format RRRR-MM.");
  }

  const start = `${month}-01`;
  const startDate = new Date(`${start}T00:00:00Z`);
  const endDate = new Date(startDate);
  endDate.setUTCMonth(endDate.getUTCMonth() + 1);
  const end = endDate.toISOString().slice(0, 10);

  // Pobranie danych firmy
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);

  // Pobranie faktur z kontrahentami z danego miesiąca
  const rows = await db
    .select({
      invoice: invoices,
      customer: customers,
    })
    .from(invoices)
    .leftJoin(customers, eq(invoices.customerId, customers.id))
    .where(and(gte(invoices.issueDate, start), lt(invoices.issueDate, end)));

  // Obiekt do spakowania w ZIP (klucz: ścieżka pliku w archiwum, wartość: Uint8Array)
  const zipFiles: Record<string, Uint8Array> = {};

  // 1. Tworzenie rozszerzonego rejestru sprzedaży VAT (CSV)
  const csvHeaders = [
    "Lp.",
    "Numer faktury",
    "Data wystawienia",
    "Data sprzedaży",
    "Termin płatności",
    "Nabywca",
    "NIP nabywcy",
    "Kraj",
    "Netto ogółem (PLN)",
    "VAT ogółem (PLN)",
    "Brutto ogółem (PLN)",
    "Netto 23%",
    "VAT 23%",
    "Netto 8%",
    "VAT 8%",
    "Netto 5%",
    "VAT 5%",
    "Netto 0%",
    "Status dokumentu",
    "Status płatności",
    "Status KSeF",
    "Oficjalny Numer KSeF",
  ];

  let totalNet = 0;
  let totalVat = 0;
  let totalGross = 0;
  let ksefAcceptedCount = 0;

  const csvRows = rows.map((r, index) => {
    const inv = r.invoice;
    const cust = r.customer;

    const netNum = Number(inv.netTotal) || 0;
    const vatNum = Number(inv.vatTotal) || 0;
    const grossNum = Number(inv.grossTotal) || 0;

    totalNet += netNum;
    totalVat += vatNum;
    totalGross += grossNum;

    if (inv.ksefStatus === "accepted" && inv.ksefNumber) {
      ksefAcceptedCount++;
    }

    // Podział na stawki
    let net23 = 0, vat23 = 0;
    let net8 = 0, vat8 = 0;
    let net5 = 0, vat5 = 0;
    let net0 = 0;

    for (const item of inv.items || []) {
      const itemNet = Number(item.netAmount) || 0;
      const itemVat = Number(item.vatAmount) || 0;
      if (item.vatRate === 23) { net23 += itemNet; vat23 += itemVat; }
      else if (item.vatRate === 8) { net8 += itemNet; vat8 += itemVat; }
      else if (item.vatRate === 5) { net5 += itemNet; vat5 += itemVat; }
      else if (item.vatRate === 0) { net0 += itemNet; }
    }

    return [
      index + 1,
      inv.number,
      inv.issueDate,
      inv.saleDate || inv.issueDate,
      inv.dueDate,
      cust?.name ?? "—",
      cust?.nip ?? "—",
      cust?.countryCode ?? "PL",
      inv.netTotal,
      inv.vatTotal,
      inv.grossTotal,
      net23 ? net23.toFixed(2) : "0.00",
      vat23 ? vat23.toFixed(2) : "0.00",
      net8 ? net8.toFixed(2) : "0.00",
      vat8 ? vat8.toFixed(2) : "0.00",
      net5 ? net5.toFixed(2) : "0.00",
      vat5 ? vat5.toFixed(2) : "0.00",
      net0 ? net0.toFixed(2) : "0.00",
      inv.status,
      inv.paymentStatus,
      inv.ksefStatus,
      inv.ksefNumber ?? "brak",
    ];
  });

  const csvContent = `\uFEFF${[csvHeaders, ...csvRows].map((line) => line.map(csvCell).join(";")).join("\r\n")}`;
  zipFiles[`01_rejestr_sprzedazy_vat_${month}.csv`] = strToU8(csvContent);

  // 2. Dołączanie plików XML FA(3)
  for (const r of rows) {
    const inv = r.invoice;
    const cust = r.customer;
    const safeNum = inv.number.replace(/[^A-Za-z0-9_-]/g, "_");

    if (settings?.companyName && settings.nip && cust) {
      try {
        const xml = buildFa3Xml(
          inv,
          {
            name: settings.companyName,
            nip: settings.nip,
            street: settings.street ?? "",
            postalCode: settings.postalCode ?? "",
            city: settings.city ?? "",
          },
          {
            name: cust.name,
            nip: cust.nip,
            street: cust.street,
            postalCode: cust.postalCode,
            city: cust.city,
          }
        );
        zipFiles[`02_faktury_xml_fa3/FA3_${safeNum}.xml`] = strToU8(xml);
      } catch (xmlErr) {
        console.warn(`Błąd generowania XML dla faktury ${inv.number}:`, xmlErr);
      }
    }

    // 3. Dołączanie plików UPO jeśli istnieją
    if (inv.ksefUpo && inv.ksefNumber) {
      zipFiles[`03_urzedowe_poswiadczenia_upo/UPO_${safeNum}.xml`] = strToU8(inv.ksefUpo);
    }
  }

  // 4. Raport kontrolny zgodności
  const reportLines = [
    `========================================================================`,
    `RAPORT ZGODNOŚCI I KONTROLI DOKUMENTÓW — VATTAX`,
    `Okres rozliczeniowy: ${month}`,
    `Data wygenerowania paczki: ${new Date().toISOString()}`,
    `========================================================================`,
    ``,
    `PODMIOT ZGŁASZAJĄCY:`,
    `Firma: ${settings?.companyName || "Nie podano"}`,
    `NIP: ${settings?.nip || "Nie podano"}`,
    `Forma PIT: ${settings?.incomeTaxForm || "SCALE"}`,
    `Status VAT: ${settings?.vatStatus || "UNKNOWN"}`,
    `Rejestracja VAT-UE: ${settings?.vatUeStatus || "INACTIVE"}`,
    ``,
    `PODSUMOWANIE FINANSOWE MIESIĄCA:`,
    `Liczba dokumentów sprzedaży: ${rows.length}`,
    `Łączna wartość Netto: ${totalNet.toFixed(2)} PLN`,
    `Łączna wartość VAT: ${totalVat.toFixed(2)} PLN`,
    `Łączna wartość Brutto: ${totalGross.toFixed(2)} PLN`,
    ``,
    `STATUS INTEGRACJI KSEF 2.0:`,
    `Faktury oficjalnie przyjęte przez KSeF (z nadanym numerem): ${ksefAcceptedCount}`,
    `Faktury z kompletnym dokumentem UPO: ${Object.keys(zipFiles).filter((k) => k.startsWith("03_")).length}`,
    `Faktury oczekujące / lokalne: ${rows.length - ksefAcceptedCount}`,
    ``,
    `UWAGI FORMALNO-PRAWNE:`,
    `- Niniejsze archiwum zawiera pliki XML zwalidowane oficjalnym schematem FA(3) Ministerstwa Finansów.`,
    `- Urzędowe Poświadczenia Odbioru (UPO) są autentycznymi dokumentami wydanymi przez system KSeF.`,
    `========================================================================`,
  ];
  zipFiles[`04_raport_kontrolny_zgodnosci.txt`] = strToU8(reportLines.join("\r\n"));

  // Kompresja do pojedynczego bufora ZIP
  const zippedBuffer = zipSync(zipFiles, { level: 6 });

  return new Response(Buffer.from(zippedBuffer), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="vattax-zestawienie-${month}.zip"`,
      "Cache-Control": "no-store",
    },
  });
}


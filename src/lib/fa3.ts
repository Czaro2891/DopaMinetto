import type { InvoiceLine } from "@/db/schema";
import { parseDecimalToMinor } from "@/lib/money";

export type Fa3InvoiceInput = {
  number: string;
  issueDate: string;
  saleDate: string;
  dueDate: string;
  netTotal: string;
  vatTotal: string;
  grossTotal: string;
  items: InvoiceLine[];
};

export type Party = {
  name: string;
  nip: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
};

const esc = (value: string | number | null | undefined) =>
  String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

const money = (value: string) => (value.includes(".") ? value : `${value}.00`);

function addressXml(party: Party): string {
  const addressLine = [party.street, [party.postalCode, party.city].filter(Boolean).join(" ")].filter(Boolean);
  if (!addressLine.length) return "";
  return `<Adres><KodKraju>PL</KodKraju><AdresL1>${esc(addressLine[0])}</AdresL1>${addressLine[1] ? `<AdresL2>${esc(addressLine[1])}</AdresL2>` : ""}</Adres>`;
}

export function buildFa3Xml(invoice: Fa3InvoiceInput, seller: Party, buyer: Party): string {
  const grouped = new Map<string, { net: bigint; vat: bigint }>();
  for (const line of invoice.items) {
    const rate = line.vatExempt ? "zw" : String(line.vatRate);
    const current = grouped.get(rate) ?? { net: 0n, vat: 0n };
    current.net += parseDecimalToMinor(line.netAmount);
    current.vat += parseDecimalToMinor(line.vatAmount);
    grouped.set(rate, current);
  }
  const totals = [...grouped.entries()].sort(([a], [b]) => Number(b) - Number(a));
  const value = (minor: bigint) => `${minor / 100n}.${String(minor % 100n).padStart(2, "0")}`;
  const summary = totals
    .map(([rate, total]) => {
      const index = rate === "23" ? 1 : rate === "8" ? 2 : rate === "5" ? 3 : rate === "0" ? 6 : 7;
      return `<P_13_${index}>${value(total.net)}</P_13_${index}>${Number(rate) > 0 ? `<P_14_${index}>${value(total.vat)}</P_14_${index}>` : ""}`;
    })
    .join("");
  const rows = invoice.items
    .map((line, index) => `<FaWiersz><NrWierszaFa>${index + 1}</NrWierszaFa><P_7>${esc(line.description)}</P_7><P_8A>${esc(line.unit)}</P_8A><P_8B>${esc(line.quantity)}</P_8B><P_9A>${money(line.unitPriceNet)}</P_9A><P_11>${money(line.netAmount)}</P_11><P_12>${line.vatExempt ? "zw" : line.vatRate}</P_12></FaWiersz>`)
    .join("");
  const sellerXml = `<Podmiot1><DaneIdentyfikacyjne><NIP>${esc(seller.nip)}</NIP><Nazwa>${esc(seller.name)}</Nazwa></DaneIdentyfikacyjne>${addressXml(seller)}</Podmiot1>`;
  const buyerXml = `<Podmiot2><DaneIdentyfikacyjne>${buyer.nip ? `<NIP>${esc(buyer.nip)}</NIP>` : ""}<Nazwa>${esc(buyer.name)}</Nazwa></DaneIdentyfikacyjne>${addressXml(buyer)}<JST>2</JST><GV>2</GV></Podmiot2>`;
  const createdAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<Faktura xmlns="http://crd.gov.pl/wzor/2025/06/25/13775/"><Naglowek><KodFormularza kodSystemowy="FA (3)" wersjaSchemy="1-0E">FA</KodFormularza><WariantFormularza>3</WariantFormularza><DataWytworzeniaFa>${createdAt}</DataWytworzeniaFa><SystemInfo>DopamiNETTO</SystemInfo></Naglowek>${sellerXml}${buyerXml}<Fa><KodWaluty>PLN</KodWaluty><P_1>${esc(invoice.issueDate)}</P_1><P_2>${esc(invoice.number)}</P_2><P_6>${esc(invoice.saleDate)}</P_6>${summary}<P_15>${money(invoice.grossTotal)}</P_15><Adnotacje><P_16>2</P_16><P_17>2</P_17><P_18>2</P_18><P_18A>2</P_18A><Zwolnienie><P_19N>1</P_19N></Zwolnienie><NoweSrodkiTransportu><P_22N>1</P_22N></NoweSrodkiTransportu><P_23>2</P_23><PMarzy><P_PMarzyN>1</P_PMarzyN></PMarzy></Adnotacje><RodzajFaktury>VAT</RodzajFaktury>${rows}<Platnosc><TerminPlatnosci><Termin>${esc(invoice.dueDate)}</Termin></TerminPlatnosci><FormaPlatnosci>6</FormaPlatnosci></Platnosc></Fa></Faktura>`;
}

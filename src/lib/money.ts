import type { InvoiceLine } from "@/db/schema";

export type DraftLineInput = {
  description: string;
  quantity: string | number;
  unit?: string;
  unitPriceNet: string | number;
  vatRate: number;
  vatExempt?: boolean;
};

export function parseDecimalToMinor(value: string | number): bigint {
  const raw = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,10}(?:\.\d{1,2})?$/.test(raw)) {
    throw new Error("Kwota musi być nieujemną liczbą z maksymalnie dwoma miejscami po przecinku.");
  }
  const [whole, fraction = ""] = raw.split(".");
  return BigInt(whole) * BigInt(100) + BigInt((fraction + "00").slice(0, 2));
}

function parseQuantityToThousandths(value: string | number): bigint {
  const raw = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,7}(?:\.\d{1,3})?$/.test(raw)) {
    throw new Error("Ilość musi być większa od zera i mieć maksymalnie trzy miejsca po przecinku.");
  }
  const [whole, fraction = ""] = raw.split(".");
  const quantity = BigInt(whole) * BigInt(1000) + BigInt((fraction + "000").slice(0, 3));
  if (quantity <= BigInt(0)) throw new Error("Ilość musi być większa od zera.");
  return quantity;
}

function roundHalfUp(numerator: bigint, denominator: bigint): bigint {
  return (numerator + denominator / BigInt(2)) / denominator;
}

export function minorToDecimal(value: bigint): string {
  const sign = value < BigInt(0) ? "-" : "";
  const absolute = value < BigInt(0) ? -value : value;
  return `${sign}${absolute / BigInt(100)}.${String(absolute % BigInt(100)).padStart(2, "0")}`;
}

export function calculateInvoiceLines(input: DraftLineInput[]): {
  lines: InvoiceLine[];
  netTotal: string;
  vatTotal: string;
  grossTotal: string;
} {
  if (!Array.isArray(input) || input.length < 1 || input.length > 100) {
    throw new Error("Faktura musi zawierać od 1 do 100 pozycji.");
  }
  let netTotal = BigInt(0);
  let vatTotal = BigInt(0);
  const lines = input.map((line) => {
    const description = String(line.description ?? "").trim();
    if (!description || description.length > 256) throw new Error("Opis usługi jest wymagany (maks. 256 znaków).");
    if (![0, 5, 8, 23].includes(line.vatRate)) throw new Error("Nieobsługiwana stawka VAT. Dostępne stawki: 23%, 8%, 5%, 0% i zw.");
    if (line.vatExempt === true && line.vatRate !== 0) throw new Error('Stawka „zw.” jest dostępna wyłącznie dla pozycji bez VAT.');
    const quantity = parseQuantityToThousandths(line.quantity);
    const unitPriceNet = parseDecimalToMinor(line.unitPriceNet);
    const net = roundHalfUp(unitPriceNet * quantity, BigInt(1000));
    const vat = roundHalfUp(net * BigInt(line.vatRate), BigInt(100));
    netTotal += net;
    vatTotal += vat;
    return {
      description,
      quantity: String(line.quantity).replace(",", "."),
      unit: String(line.unit ?? "usł.").trim().slice(0, 32) || "usł.",
      unitPriceNet: minorToDecimal(unitPriceNet),
      vatRate: line.vatRate,
      ...(line.vatExempt === true ? { vatExempt: true } : {}),
      netAmount: minorToDecimal(net),
      vatAmount: minorToDecimal(vat),
      grossAmount: minorToDecimal(net + vat),
    };
  });
  return {
    lines,
    netTotal: minorToDecimal(netTotal),
    vatTotal: minorToDecimal(vatTotal),
    grossTotal: minorToDecimal(netTotal + vatTotal),
  };
}

export function isValidPolishNip(value: string): boolean {
  const nip = value.replace(/[\s-]/g, "");
  if (!/^\d{10}$/.test(nip)) return false;
  const weights = [6, 5, 7, 2, 3, 4, 5, 6, 7];
  const checksum = weights.reduce((sum, weight, index) => sum + weight * Number(nip[index]), 0) % 11;
  return checksum !== 10 && checksum === Number(nip[9]);
}

export function formatMoney(value: string | number): string {
  const raw = String(value).trim().replace(/\s/g, "").replace(",", ".");
  if (!/^-?\d{1,14}(?:\.\d{1,2})?$/.test(raw)) return "—";
  const negative = raw.startsWith("-");
  const unsigned = negative ? raw.slice(1) : raw;
  const [wholeText, fractional = ""] = unsigned.split(".");
  const whole = BigInt(wholeText);
  const formattedWhole = new Intl.NumberFormat("pl-PL", { maximumFractionDigits: 0 }).format(whole);
  const cents = (fractional + "00").slice(0, 2);
  return `${negative ? "−" : ""}${formattedWhole},${cents}\u00a0zł`;
}

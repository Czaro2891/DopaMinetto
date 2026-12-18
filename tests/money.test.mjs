import test from "node:test";
import assert from "node:assert/strict";
import { calculateInvoiceLines, formatMoney, isValidPolishNip, parseDecimalToMinor } from "../src/lib/money.ts";

test("calculation uses exact cents for a 1,500 PLN net service", () => {
  const result = calculateInvoiceLines([{ description: "Sprzątanie biura", quantity: "1", unit: "usł.", unitPriceNet: "1500.00", vatRate: 23 }]);
  assert.equal(result.netTotal, "1500.00");
  assert.equal(result.vatTotal, "345.00");
  assert.equal(result.grossTotal, "1845.00");
});

test("line rounding is half-up and totals are summed from rounded lines", () => {
  const result = calculateInvoiceLines([
    { description: "A", quantity: "1", unit: "usł.", unitPriceNet: "19.99", vatRate: 23 },
    { description: "B", quantity: "1.5", unit: "h", unitPriceNet: "0.01", vatRate: 8 },
  ]);
  assert.equal(result.lines[0].vatAmount, "4.60");
  assert.equal(result.lines[1].netAmount, "0.02");
  assert.equal(result.netTotal, "20.01");
  assert.equal(result.vatTotal, "4.60");
  assert.equal(result.grossTotal, "24.61");
});

test("keeps VAT exemption distinct from an ordinary 0% rate", () => {
  const result = calculateInvoiceLines([
    { description: "Usługa zwolniona", quantity: "1", unitPriceNet: "500", vatRate: 0, vatExempt: true },
  ]);
  assert.equal(result.lines[0].vatRate, 0);
  assert.equal(result.lines[0].vatExempt, true);
  assert.equal(result.vatTotal, "0.00");
  assert.throws(() => calculateInvoiceLines([
    { description: "Nieprawidłowa", quantity: "1", unitPriceNet: "10", vatRate: 23, vatExempt: true },
  ]));
});

test("rejects malformed amounts, unsupported rates and empty invoices", () => {
  assert.throws(() => parseDecimalToMinor("1.001"));
  assert.throws(() => calculateInvoiceLines([]));
  assert.throws(() => calculateInvoiceLines([{ description: "X", quantity: "1", unitPriceNet: "10", vatRate: 7 }]));
});

test("validates Polish NIP checksum", () => {
  assert.equal(isValidPolishNip("526-025-02-74"), true);
  assert.equal(isValidPolishNip("5260250275"), false);
  assert.equal(isValidPolishNip("123"), false);
});

test("formats money without binary floating point", () => {
  assert.match(formatMoney("1845.00"), /1\s?845,00\s?zł/);
});

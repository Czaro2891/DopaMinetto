import test from "node:test";
import assert from "node:assert/strict";
import { buildFa3Xml } from "../src/lib/fa3.js";
import { validateFa3Xml } from "../src/lib/ksef-validator.js";

test("generates XML FA(3) that passes official XSD schema validation", async () => {
  const invoice = {
    number: "FV/2026/01/001",
    issueDate: "2026-03-01",
    saleDate: "2026-03-01",
    dueDate: "2026-03-15",
    netTotal: "1500.00",
    vatTotal: "345.00",
    grossTotal: "1845.00",
    items: [
      {
        description: "Konsultacje technologiczne i audyt KSeF",
        unit: "usł",
        quantity: "1",
        unitPriceNet: "1500.00",
        netAmount: "1500.00",
        vatRate: 23,
        vatAmount: "345.00",
        grossAmount: "1845.00",
      },
    ],
  };

  const seller = {
    name: "Magdalena Usługi IT",
    nip: "5252899450",
    street: "ul. Marszałkowska 10",
    postalCode: "00-001",
    city: "Warszawa",
  };

  const buyer = {
    name: "Klient Korporacyjny Sp. z o.o.",
    nip: "5252899450",
    street: "ul. Prosta 20",
    postalCode: "00-850",
    city: "Warszawa",
  };

  const xml = buildFa3Xml(invoice, seller, buyer);
  assert.ok(xml.includes("<KodFormularza kodSystemowy=\"FA (3)\" wersjaSchemy=\"1-0E\">FA</KodFormularza>"));
  assert.ok(xml.includes("<WariantFormularza>3</WariantFormularza>"));

  const validation = await validateFa3Xml(xml);
  if (!validation.valid) {
    console.error("XSD Validation Errors:", validation.errors);
  }
  assert.equal(validation.valid, true, "XML FA(3) must be 100% compliant with official Ministry of Finance XSD");
});

test("writes zw for a VAT-exempt line", () => {
  const xml = buildFa3Xml({
    number: "FV/2026/02/001",
    issueDate: "2026-03-01",
    saleDate: "2026-03-01",
    dueDate: "2026-03-15",
    netTotal: "500.00",
    vatTotal: "0.00",
    grossTotal: "500.00",
    items: [{ description: "Usługa zwolniona", unit: "usł.", quantity: "1", unitPriceNet: "500.00", netAmount: "500.00", vatRate: 0, vatExempt: true, vatAmount: "0.00", grossAmount: "500.00" }],
  }, { name: "Sprzedawca", nip: "5252899450", street: null, postalCode: null, city: null }, { name: "Nabywca", nip: "5252899450", street: null, postalCode: null, city: null });
  assert.ok(xml.includes("<P_13_7>500.00</P_13_7>"));
  assert.ok(xml.includes("<P_12>zw</P_12>"));
});


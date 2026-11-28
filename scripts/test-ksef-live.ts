import { KsefClient } from "../src/lib/ksef-client";
import { buildFa3Xml } from "../src/lib/fa3";
import { validateFa3Xml } from "../src/lib/ksef-validator";
import dotenv from "dotenv";

dotenv.config();

const nip = process.env.TEST_KSEF_NIP?.replace(/[\s-]/g, "") || process.env.KSEF_NIP?.replace(/[\s-]/g, "");
const token = process.env.TEST_KSEF_TOKEN || process.env.KSEF_TOKEN;

async function runLiveTest() {
  console.log("=== KSeF API 2.0 Live Integration Test (Środowisko TEST) ===");

  if (!nip || !token) {
    console.error("\n[BŁĄD]: Brak skonfigurowanych zmiennych testowych.");
    console.log("Dodaj do pliku .env następujące zmienne:");
    console.log("  TEST_KSEF_NIP=1234567890");
    console.log("  TEST_KSEF_TOKEN=twój_token_z_ksef_test");
    console.log("\nMożesz też przekazać je bezpośrednio przy uruchomieniu:");
    console.log("  $env:TEST_KSEF_NIP='...'; $env:TEST_KSEF_TOKEN='...'; npx tsx scripts/test-ksef-live.ts");
    process.exit(1);
  }

  console.log(`Konfiguracja: NIP=${nip}, Długość tokena=${token.length}`);
  const client = new KsefClient("TEST");

  // Krok 1: Challenge
  console.log("\n1. Pobieranie challenge...");
  const challenge = await client.getChallenge();
  console.log(`   OK! Challenge: ${challenge.challenge.slice(0, 16)}..., Data: ${challenge.timestamp}`);

  // Krok 2: Certyfikaty publiczne MF
  console.log("\n2. Pobieranie certyfikatów kluczy publicznych MF...");
  const certs = await client.getPublicKeyCertificates();
  console.log(`   OK! Liczba dostępnych certyfikatów: ${certs.length}`);

  // Krok 3: Uwierzytelnienie
  console.log("\n3. Szyfrowanie tokena i autoryzacja (wymiana na JWT)...");
  const accessToken = await client.authenticateWithKsefToken(nip, token);
  console.log(`   OK! Uzyskano token dostępowy JWT (długość: ${accessToken.length})`);

  // Krok 4: Generowanie próbnej faktury FA(3)
  console.log("\n4. Generowanie i walidacja próbnej faktury XML FA(3)...");
  const now = new Date();
  const dateStr = now.toISOString().split("T")[0];
  const invNumber = `TEST/${now.getFullYear()}/${String(now.getMonth() + 1).padStart(2, "0")}/${Math.floor(1000 + Math.random() * 9000)}`;

  const sampleInvoice = {
    number: invNumber,
    issueDate: dateStr,
    saleDate: dateStr,
    dueDate: dateStr,
    netTotal: "100.00",
    vatTotal: "23.00",
    grossTotal: "123.00",
    items: [
      {
        description: "Testowa usługa integracyjna KSeF 2.0",
        unit: "usł.",
        quantity: "1",
        unitPriceNet: "100.00",
        netAmount: "100.00",
        vatRate: 23,
        vatAmount: "23.00",
        grossAmount: "123.00",
      },
    ],
  };

  const seller = {
    name: "Podmiot Testowy Sprzedawca",
    nip: nip,
    street: "ul. Testowa 1",
    postalCode: "00-001",
    city: "Warszawa",
  };

  const buyer = {
    name: "Podmiot Testowy Nabywca Sp. z o.o.",
    nip: nip, // na testowym środowisku KSeF można wystawić na własny NIP
    street: "ul. Odbiorcy 2",
    postalCode: "00-002",
    city: "Warszawa",
  };

  const xml = buildFa3Xml(sampleInvoice, seller, buyer);
  const validation = await validateFa3Xml(xml);
  if (!validation.valid) {
    throw new Error(`Walidacja XSD nie powiodła się: ${JSON.stringify(validation.errors)}`);
  }
  console.log("   OK! Faktura XML wygenerowana i pomyślnie zwalidowana schematem XSD FA(3).");

  // Krok 5: Wysyłka w sesji online
  console.log("\n5. Otwieranie sesji interaktywnej i przesyłanie zaszyfrowanej faktury...");
  const result = await client.submitInvoiceFlow(nip, token, xml);
  console.log(`   SUKCES! Faktura przekazana do KSeF:`);
  console.log(`   - Numer referencyjny sesji: ${result.sessionReferenceNumber}`);
  console.log(`   - Numer referencyjny faktury: ${result.invoiceReferenceNumber}`);

  // Krok 6: Sprawdzenie statusu sesji
  console.log("\n6. Odpytywanie o status przetwarzania...");
  await new Promise((r) => setTimeout(r, 3000));
  const status = await client.getSessionStatus(result.sessionReferenceNumber, accessToken);
  console.log("   Status sesji z KSeF:", JSON.stringify(status, null, 2));

  console.log("\n=== TEST ZAKOŃCZONY SUKCESEM ===");
}

runLiveTest().catch((err) => {
  console.error("\n[BŁĄD TESTU KSEF]:", err.message || err);
  process.exit(1);
});


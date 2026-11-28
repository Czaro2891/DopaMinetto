import { describe, it } from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { requireIsolatedDatabase } from "./isolated-db-guard.mjs";
import { unzipSync } from "fflate";

dotenv.config();
requireIsolatedDatabase();

import { db } from "../src/db/index";
import { appSessions, appUsers } from "../src/db/schema";
import { randomBytes, createHash } from "node:crypto";
import { eq } from "drizzle-orm";

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

describe("VATTAX ZIP Export & AI Assistant Live HTTP Tests", () => {
  const PORT = process.env.PORT || 3000;
  const BASE_URL = `http://localhost:${PORT}`;
  let sessionCookie = "";

  it("Setup authenticated session for testing", async () => {
    // Utwórz lub znajdź użytkownika
    let [user] = await db.select().from(appUsers).limit(1);
    assert.ok(user, "User must exist");

    // Utwórz ważną sesję w bazie
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 3600 * 1000);
    await db.insert(appSessions).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt,
    });

    sessionCookie = `magdalena_session=${token}`;
  });

  it("blocks KSeF submission when server opt-in is disabled", async () => {
    const response = await fetch(`${BASE_URL}/api/ksef/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: sessionCookie },
      body: JSON.stringify({ invoiceId: "00000000-0000-4000-8000-000000000000", confirm: true }),
    });
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "KSEF_SEND_BLOCKED");
  });

  it("GET /api/export/zip returns valid ZIP archive with VAT register, XML, and compliance report", async () => {
    const response = await fetch(`${BASE_URL}/api/export/zip?month=2026-11`, {
      headers: {
        Cookie: sessionCookie,
      },
    });

    assert.strictEqual(response.status, 200, "ZIP export must respond with 200");
    assert.strictEqual(response.headers.get("Content-Type"), "application/zip");
    assert.ok(response.headers.get("Content-Disposition")?.includes("vattax-zestawienie-2026-11.zip"));

    const arrayBuffer = await response.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    assert.ok(buffer.length > 0, "ZIP buffer must not be empty");

    // Test unzipping using fflate
    const unzipped = unzipSync(new Uint8Array(buffer));
    const fileNames = Object.keys(unzipped);

    // Verify mandatory files
    assert.ok(
      fileNames.some((f) => f.includes("01_rejestr_sprzedazy_vat_2026-11.csv") || f.includes("01_rejestr_sprzedazy_vat_2026_11.csv")),
      `Archive must contain VAT sales register CSV. Found files: ${fileNames.join(", ")}`
    );
    assert.ok(
      fileNames.some((f) => f.includes("04_raport_kontrolny_zgodnosci.txt")),
      "Archive must contain compliance report"
    );

    // Read report content
    const reportKey = fileNames.find((f) => f.includes("04_raport_kontrolny_zgodnosci.txt"));
    assert.ok(reportKey, "Report file key must exist");
    const reportText = new TextDecoder().decode(unzipped[reportKey]);
    assert.ok(reportText.includes("RAPORT ZGODNOŚCI I KONTROLI DOKUMENTÓW — VATTAX"), "Report must include header");
    assert.ok(reportText.includes("PODSUMOWANIE FINANSOWE MIESIĄCA"), "Report must include summary");
  });

  it("POST /api/assistant correctly processes financial_summary intent", async () => {
    const response = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ message: "Ile zarobiłam w tym miesiącu?" }),
    });

    assert.strictEqual(response.status, 200);
    const data = await response.json();

    assert.strictEqual(data.intent, "financial_summary");
    assert.ok(data.summary, "Must return summary object");
    assert.ok(typeof data.summary.sumNet === "string");
    assert.ok(typeof data.summary.sumGross === "string");
    assert.ok(data.reply.includes("Podsumowanie sprzedaży"));
  });

  it("POST /api/assistant correctly processes ksef_audit intent", async () => {
    const response = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ message: "Sprawdź status w KSeF" }),
    });

    assert.strictEqual(response.status, 200);
    const data = await response.json();

    assert.strictEqual(data.intent, "ksef_audit");
    assert.ok(data.ksefStats, "Must return ksefStats object");
    assert.strictEqual(typeof data.ksefStats.accepted, "number");
    assert.ok(data.reply.includes("Raport integracji KSeF"));
  });

  it("POST /api/assistant processes multi-line invoice draft", async () => {
    const response = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ message: "Przygotuj fakturę dla ABC: 10 godzin konsultacji po 150 zł oraz audyt za 1000 zł" }),
    });

    assert.strictEqual(response.status, 200);
    const data = await response.json();

    assert.strictEqual(data.intent, "draft_invoice");
    assert.strictEqual(data.requiresUserReview, true, "Human-in-the-loop requirement");
    assert.ok(data.lines && data.lines.length >= 2, "Must parse multiple lines");
  });

  it("POST /api/assistant explains why invoice was rejected by KSeF (e.g. 005/2026)", async () => {
    const response = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ message: "Sprawdz dla czego faktura numer 005/2026 zostala odrzucona" }),
    });

    assert.strictEqual(response.status, 200);
    const data = await response.json();

    assert.strictEqual(data.intent, "invoice_rejection_reason");
    assert.ok(data.reply.includes("005/2026"), "Must identify invoice number in reply");
    assert.ok(data.reply.includes("Nie znaleziono faktury"), "Unknown invoices must not be reported as rejected");
    assert.equal(data.invoiceDetails, null);
  });

  it("POST /api/assistant proposes and executes 'add_customer' action", async () => {
    // 1. Zapytanie asystenta o dodanie nowego kontrahenta
    const askRes = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ message: "Dodaj nowego kontrahenta: TestBud Sp. z o.o., NIP 5250005834" }),
    });

    assert.strictEqual(askRes.status, 200);
    const askData = await askRes.json();
    assert.strictEqual(askData.intent, "add_customer");
    assert.ok(askData.action, "Should return proposed action");
    assert.strictEqual(askData.action.type, "add_customer");
    assert.strictEqual(askData.action.payload.name, "TestBud Sp. z o.o.");

    // 2. Wykonanie akcji przez potwierdzenie (human-in-the-loop)
    const execRes = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ confirmAction: askData.action }),
    });

    assert.strictEqual(execRes.status, 200);
    const execData = await execRes.json();
    assert.strictEqual(execData.executed, true);
    assert.ok(execData.createdCustomer?.id);
    assert.strictEqual(execData.createdCustomer.name, "TestBud Sp. z o.o.");
  });

  it("POST /api/assistant proposes and executes 'add_service' action", async () => {
    // 1. Zapytanie asystenta o dodanie nowej usługi
    const askRes = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ message: "Dodaj nową usługę Konsultacje Biznesowe AI, 350 zł netto, VAT 23%" }),
    });

    assert.strictEqual(askRes.status, 200);
    const askData = await askRes.json();
    assert.strictEqual(askData.intent, "add_service");
    assert.ok(askData.action, "Should return proposed action");
    assert.strictEqual(askData.action.type, "add_service");
    assert.strictEqual(askData.action.payload.vatRate, 23);

    // 2. Wykonanie akcji po akceptacji
    const execRes = await fetch(`${BASE_URL}/api/assistant`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: sessionCookie,
      },
      body: JSON.stringify({ confirmAction: askData.action }),
    });

    assert.strictEqual(execRes.status, 200);
    const execData = await execRes.json();
    assert.strictEqual(execData.executed, true);
    assert.ok(execData.createdService?.id);
    assert.strictEqual(execData.createdService.name, "Konsultacje Biznesowe AI");
    assert.strictEqual(execData.createdService.netPrice, "350.00");
  });
});

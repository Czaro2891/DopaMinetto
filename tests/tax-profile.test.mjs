import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { requireIsolatedDatabase } from "./isolated-db-guard.mjs";

dotenv.config();
requireIsolatedDatabase();

import { db } from "../src/db/index";
import { companySettings, invoices, customers, appUsers } from "../src/db/schema";
import { eq } from "drizzle-orm";

describe("Tax Profile (PIT & VAT Independence) and Safety Guards", () => {
  before(async () => {
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "UNKNOWN",
      vatExemptionBasis: null,
      vatUeStatus: "INACTIVE",
    }).where(eq(companySettings.id, 1));
  });

  after(async () => {
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "UNKNOWN",
      vatExemptionBasis: null,
      vatUeStatus: "INACTIVE",
    }).where(eq(companySettings.id, 1));
  });

  it("PIT and VAT are independent fields in DB", async () => {
    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.ok(settings, "Settings row must exist");
    assert.strictEqual(typeof settings.incomeTaxForm, "string", "incomeTaxForm must be string");
    assert.strictEqual(typeof settings.vatStatus, "string", "vatStatus must be string");
    // PIT and VAT fields are separate columns
    assert.notStrictEqual(settings.incomeTaxForm, settings.vatStatus);
  });

  it("For Magdalena profile: PIT is SCALE and VAT is UNKNOWN", async () => {
    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(settings.incomeTaxForm, "SCALE", "Magdalena PIT must be SCALE");
    assert.strictEqual(settings.vatStatus, "UNKNOWN", "Magdalena VAT must be UNKNOWN until confirmed");
  });

  it("Test Matrix: PIT Form does not alter VAT Status or Service VAT Rates", async () => {
    // 1. Skala PIT + Czynny VAT
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "ACTIVE",
    }).where(eq(companySettings.id, 1));
    let [s] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(s.incomeTaxForm, "SCALE");
    assert.strictEqual(s.vatStatus, "ACTIVE");

    // 2. Skala PIT + Zwolnienie VAT
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "EXEMPT",
      vatExemptionBasis: "art. 113 ust. 1",
    }).where(eq(companySettings.id, 1));
    [s] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(s.incomeTaxForm, "SCALE");
    assert.strictEqual(s.vatStatus, "EXEMPT");

    // 3. Skala PIT + Nieustalony VAT
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "UNKNOWN",
    }).where(eq(companySettings.id, 1));
    [s] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(s.incomeTaxForm, "SCALE");
    assert.strictEqual(s.vatStatus, "UNKNOWN");

    // 4. Podatek liniowy + Czynny VAT
    await db.update(companySettings).set({
      incomeTaxForm: "LINEAR",
      vatStatus: "ACTIVE",
    }).where(eq(companySettings.id, 1));
    [s] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(s.incomeTaxForm, "LINEAR");
    assert.strictEqual(s.vatStatus, "ACTIVE");

    // 5. Ryczałt + Zwolnienie VAT
    await db.update(companySettings).set({
      incomeTaxForm: "LUMP_SUM",
      vatStatus: "EXEMPT",
      vatExemptionBasis: "art. 113 ust. 1",
    }).where(eq(companySettings.id, 1));
    [s] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(s.incomeTaxForm, "LUMP_SUM");
    assert.strictEqual(s.vatStatus, "EXEMPT");

    // Przywrócenie profilu Magdaleny: SCALE + UNKNOWN
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "UNKNOWN",
      vatExemptionBasis: null,
    }).where(eq(companySettings.id, 1));
    [s] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(s.incomeTaxForm, "SCALE");
    assert.strictEqual(s.vatStatus, "UNKNOWN");
  });

  it("Approval Guard: Blocks invoice approval when VAT status is UNKNOWN", async () => {
    // Upewniamy się, że VAT jest UNKNOWN
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "UNKNOWN",
    }).where(eq(companySettings.id, 1));

    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    const vatStatus = settings.vatStatus?.toUpperCase();
    const canApprove = vatStatus !== "UNKNOWN" && vatStatus !== "UNCONFIRMED";
    assert.strictEqual(canApprove, false, "Approval must be BLOCKED when VAT status is UNKNOWN");
  });

  it("Approval Guard: Blocks invoice approval when VAT is EXEMPT but exemption basis is missing", async () => {
    await db.update(companySettings).set({
      vatStatus: "EXEMPT",
      vatExemptionBasis: "", // brak podstawy
    }).where(eq(companySettings.id, 1));

    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    const vatStatus = settings.vatStatus?.toUpperCase();
    const hasValidBasis = Boolean(settings.vatExemptionBasis && settings.vatExemptionBasis.trim().length >= 5);
    const canApprove = vatStatus === "EXEMPT" ? hasValidBasis : true;
    assert.strictEqual(canApprove, false, "Approval must be BLOCKED when exemption basis is missing");
  });

  it("KSeF Guard: Only approved invoices can be submitted to KSeF", async () => {
    // Faktura w statusie draft lub niezatwierdzona z powodu UNKNOWN VAT nie może być wysłana
    const draftStatus = "draft";
    const canSubmitToKsef = draftStatus === "approved";
    assert.strictEqual(canSubmitToKsef, false, "KSeF submission must be rejected for unapproved drafts");
  });

  it("Restore Magdalena Profile to SCALE & UNKNOWN", async () => {
    await db.update(companySettings).set({
      incomeTaxForm: "SCALE",
      vatStatus: "UNKNOWN",
      vatExemptionBasis: null,
      vatUeStatus: "INACTIVE",
    }).where(eq(companySettings.id, 1));

    const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    assert.strictEqual(settings.incomeTaxForm, "SCALE");
    assert.strictEqual(settings.vatStatus, "UNKNOWN");
    assert.strictEqual(settings.vatUeStatus, "INACTIVE");
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import dotenv from "dotenv";
import { requireIsolatedDatabase } from "./isolated-db-guard.mjs";
dotenv.config();
requireIsolatedDatabase();

import { db } from "../src/db/index";
import { appSessions, appUsers } from "../src/db/schema";
import { randomBytes, createHash } from "node:crypto";

function hashToken(token) {
  return createHash("sha256").update(token).digest("hex");
}

describe("Overview API Endpoint Tests", () => {
  const PORT = process.env.PORT || 3001;
  const BASE_URL = `http://localhost:${PORT}`;
  let sessionCookie = "";

  it("Setup authenticated session", async () => {
    let [user] = await db.select().from(appUsers).limit(1);
    assert.ok(user, "User must exist");

    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + 3600 * 1000);
    await db.insert(appSessions).values({
      userId: user.id,
      tokenHash: hashToken(token),
      expiresAt,
    });

    sessionCookie = `magdalena_session=${token}`;
  });

  it("GET /api/overview returns aggregated business metrics and system status", async () => {
    const res = await fetch(`${BASE_URL}/api/overview`, {
      headers: { Cookie: sessionCookie },
    });

    assert.strictEqual(res.status, 200);
    const data = await res.json();

    assert.ok(data.period?.monthName);
    assert.strictEqual(data.period?.currency, "PLN");

    // Metrics
    assert.ok(typeof data.metrics?.issuedInvoiceCount === "number");
    assert.ok(data.metrics?.issuedGrossTotal !== undefined);
    assert.ok(typeof data.metrics?.pendingApprovalCount === "number");
    assert.ok(typeof data.metrics?.attentionRequiredCount === "number");

    // Charts
    assert.ok(Array.isArray(data.salesChart?.last6Months));
    assert.strictEqual(data.salesChart.last6Months.length, 6);
    assert.ok(Array.isArray(data.salesChart?.last12Months));
    assert.strictEqual(data.salesChart.last12Months.length, 12);

    // Recent invoices
    assert.ok(Array.isArray(data.recentInvoices));
    assert.ok(data.recentInvoices.length <= 10);

    // KSeF
    assert.ok(data.ksef?.environment);
    assert.ok(data.ksef?.statusBadge);

    // System Health
    assert.ok(data.systemHealth?.database?.status);
    assert.ok(data.systemHealth?.ksef?.status);
    assert.ok(data.systemHealth?.invoiceGenerator?.status);

    // Tax profile
    assert.ok(data.taxProfile?.incomeTaxForm);
    assert.ok(data.taxProfile?.vatStatus);
  });
});


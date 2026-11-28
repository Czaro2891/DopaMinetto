import { createHash } from "node:crypto";
import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { auditLogs, invoices, ksefAttempts } from "@/db/schema";
import type { KsefEnvironment } from "@/lib/ksef-client";

export type RemoteInvoice = { referenceNumber: string; invoiceHash: string; ksefNumber?: string | null; status: { code: number } };
export interface AttemptTransport {
  open(): Promise<string>;
  send(session: string): Promise<string>;
  close?(session: string): Promise<void>;
  list(session: string): Promise<RemoteInvoice[]>;
  upo(session: string, reference: string): Promise<string>;
}

export function xmlHash(xml: string): string {
  return createHash("sha256").update(xml, "utf8").digest("base64");
}

/** Claim is permanent: a crash, timeout, rejection or duplicate never permits a resend. */
export async function submitOnce(input: { invoiceId: string; environment: KsefEnvironment; sellerNip: string; hash: string; actorId: number; transport: AttemptTransport }) {
  const claimed = await db.transaction(async (tx) => {
    const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId)).for("update");
    if (!invoice || invoice.status !== "approved" || invoice.ksefStatus !== "not_started" || invoice.ksefReference || invoice.ksefNumber) return false;
    // Legacy attempts may have lost the reference; do not treat them as unsent.
    const [legacy] = await tx.select({ id: auditLogs.id }).from(auditLogs).where(and(eq(auditLogs.entityId, input.invoiceId), inArray(auditLogs.action, ["ksef.invoice_submitted", "ksef.send_error"]))).limit(1);
    if (legacy) return false;
    const [attempt] = await tx.insert(ksefAttempts).values({ invoiceId: input.invoiceId, environment: input.environment, sellerNip: input.sellerNip, invoiceHash: input.hash }).onConflictDoNothing().returning();
    if (!attempt) return false;
    await tx.update(invoices).set({ ksefStatus: "claimed", updatedAt: new Date() }).where(eq(invoices.id, input.invoiceId));
    await tx.insert(auditLogs).values({ actorId: input.actorId, action: "ksef.attempt_claimed", entityType: "invoice", entityId: input.invoiceId, metadata: { environment: input.environment, invoiceHash: input.hash } });
    return true;
  });
  if (!claimed) return { state: "blocked" as const };
  try {
    const session = await input.transport.open();
    if (!session) throw new Error("Missing session reference");
    // Persist session and the ambiguous state before any bytes can be sent.
    await db.transaction(async (tx) => {
      await tx.update(ksefAttempts).set({ sessionReference: session, state: "unknown", updatedAt: new Date() }).where(eq(ksefAttempts.invoiceId, input.invoiceId));
      await tx.update(invoices).set({ ksefStatus: "unknown", updatedAt: new Date() }).where(eq(invoices.id, input.invoiceId));
    });
    const reference = await input.transport.send(session);
    if (!reference) throw new Error("Missing invoice reference");
    await db.transaction(async (tx) => {
      await tx.update(ksefAttempts).set({ invoiceReference: reference, state: "submitted", updatedAt: new Date() }).where(and(eq(ksefAttempts.invoiceId, input.invoiceId), eq(ksefAttempts.state, "unknown")));
      await tx.update(invoices).set({ ksefReference: reference, ksefStatus: "submitted", updatedAt: new Date() }).where(and(eq(invoices.id, input.invoiceId), eq(invoices.ksefStatus, "unknown")));
    });
    try { await input.transport.close?.(session); } catch { /* Session expires automatically; do not resend. */ }
    return { state: "submitted" as const, session, reference };
  } catch {
    // Includes failures before send: conservative permanent block, never retry.
    return { state: "unknown" as const };
  }
}

export async function reconcileAttempt(invoiceId: string, transport: AttemptTransport) {
  const [attempt] = await db.select().from(ksefAttempts).where(eq(ksefAttempts.invoiceId, invoiceId));
  if (!attempt || !attempt.sessionReference) return { state: "unknown" as const };
  const list = await transport.list(attempt.sessionReference);
  const matches = list.filter((item) => item.invoiceHash === attempt.invoiceHash && (!attempt.invoiceReference || item.referenceNumber === attempt.invoiceReference));
  if (matches.length !== 1 || !matches[0].referenceNumber) return { state: "unknown" as const };
  const match = matches[0];
  try { await transport.close?.(attempt.sessionReference); } catch { /* Repeated close may fail if already closed. */ }
  const state = match.status?.code === 200 && match.ksefNumber ? "accepted" : match.status?.code >= 400 ? "rejected" : "submitted";
  let upo: string | undefined;
  if (state === "accepted") {
    try { upo = await transport.upo(attempt.sessionReference, match.referenceNumber); } catch { /* UPO may not yet be available. */ }
  }
  return db.transaction(async (tx) => {
    const [current] = await tx.select().from(ksefAttempts).where(eq(ksefAttempts.invoiceId, invoiceId)).for("update");
    if (!current || current.sessionReference !== attempt.sessionReference || current.invoiceHash !== attempt.invoiceHash || (current.invoiceReference && current.invoiceReference !== match.referenceNumber)) return { state: "unknown" as const };
    // A stale response must never downgrade a final state.
    if (current.state === "accepted" && state !== "accepted") return { state: "accepted" as const };
    if (current.state === "rejected" && state !== "rejected") return { state: "rejected" as const };
    await tx.update(ksefAttempts).set({ invoiceReference: match.referenceNumber, state, statusCode: match.status.code, updatedAt: new Date() }).where(eq(ksefAttempts.invoiceId, invoiceId));
    await tx.update(invoices).set({ ksefReference: match.referenceNumber, ksefStatus: state, ...(state === "accepted" ? { ksefNumber: match.ksefNumber, status: "sent", ...(upo ? { ksefUpo: upo } : {}) } : {}), updatedAt: new Date() }).where(eq(invoices.id, invoiceId));
    return { state, ksefNumber: match.ksefNumber ?? null, hasUpo: Boolean(upo) };
  });
}

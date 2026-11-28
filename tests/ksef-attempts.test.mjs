import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { pool } from "../src/db/index.ts";
import { submitOnce, reconcileAttempt, xmlHash } from "../src/lib/ksef-attempts.ts";

const url = new URL(process.env.DATABASE_URL || "postgresql://invalid/invalid");
if (process.env.KSEF_ISOLATED_TEST !== "yes" || !["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/dopaminetto_int_")) {
  throw new Error("Tests require an explicitly enabled, separately named local test database.");
}
const hash = xmlHash("synthetic XML");
const otherHash = xmlHash("different XML");
async function invoice() {
  const customer = randomUUID();
  const id = randomUUID();
  await pool.query("insert into app_users (id, full_name, password_hash) values (1, 'Test', 'unused') on conflict do nothing");
  await pool.query("insert into customers (id,name) values ($1,'Synthetic')", [customer]);
  await pool.query("insert into invoices (id,number,customer_id,issue_date,sale_date,due_date,status,net_total,vat_total,gross_total,items,idempotency_key) values ($1,$2,$3,'2026-01-01','2026-01-01','2026-01-15','approved',1,0.23,1.23,'[]',$4)", [id, randomUUID().replaceAll("-", ""), customer, randomUUID()]);
  return id;
}
function transport(overrides = {}) {
  return { open: async () => "session-1", send: async () => "invoice-1", list: async () => [], upo: async () => "<upo/>", ...overrides };
}
const input = (id, client) => ({ invoiceId: id, environment: "TEST", sellerNip: "1234567890", hash, actorId: 1, transport: client });

test("parallel calls claim exactly once and send once", async () => {
  const id = await invoice();
  let sends = 0;
  const client = transport({ send: async () => { sends++; await new Promise(r => setTimeout(r, 50)); return "invoice-1"; } });
  const results = await Promise.all(Array.from({ length: 12 }, () => submitOnce(input(id, client))));
  assert.equal(sends, 1);
  assert.equal(results.filter(r => r.state === "submitted").length, 1);
  assert.equal(results.filter(r => r.state === "blocked").length, 11);
});

test("timeout after remote receipt is reconciled by saved session and exact hash without resend", async () => {
  const id = await invoice();
  let sends = 0;
  const client = transport({ send: async () => { sends++; throw new Error("timeout after remote receipt"); }, list: async () => [{ referenceNumber: "invoice-1", invoiceHash: hash, ksefNumber: "ksef-1", status: { code: 200 } }] });
  assert.equal((await submitOnce(input(id, client))).state, "unknown");
  assert.equal((await submitOnce(input(id, client))).state, "blocked");
  assert.equal((await reconcileAttempt(id, client)).state, "accepted");
  assert.equal((await submitOnce(input(id, client))).state, "blocked");
  assert.equal(sends, 1);
  const saved = await pool.query("select i.ksef_status,i.ksef_number,i.ksef_upo,a.session_reference,a.invoice_reference from invoices i join ksef_attempts a on a.invoice_id=i.id where i.id=$1", [id]);
  assert.equal(saved.rows[0].ksef_status, "accepted");
  assert.equal(saved.rows[0].session_reference, "session-1");
  assert.equal(saved.rows[0].invoice_reference, "invoice-1");
  assert.equal(saved.rows[0].ksef_upo, "<upo/>");
  assert.equal((await reconcileAttempt(id, transport({ list: async () => [{ referenceNumber: "invoice-1", invoiceHash: hash, status: { code: 100 } }] }))).state, "accepted");
});

test("missing, different or multiple matches never unlock an unknown attempt", async () => {
  const id = await invoice();
  const failing = transport({ send: async () => { throw new Error("timeout"); } });
  await submitOnce(input(id, failing));
  for (const list of [[], [{ referenceNumber: "x", invoiceHash: otherHash, status: { code: 200 } }], [{ referenceNumber: "x", invoiceHash: hash, status: { code: 100 } }, { referenceNumber: "y", invoiceHash: hash, status: { code: 100 } }]]) {
    assert.equal((await reconcileAttempt(id, transport({ list: async () => list }))).state, "unknown");
  }
  assert.equal((await submitOnce(input(id, transport()))).state, "blocked");
});

test("reconciliation during an in-flight send cannot be downgraded by the send response", async () => {
  const id = await invoice();
  let release;
  let started;
  const entered = new Promise(resolve => { started = resolve; });
  const pending = new Promise(resolve => { release = resolve; });
  const client = transport({ send: async () => { started(); await pending; return "invoice-1"; }, list: async () => [{ referenceNumber: "invoice-1", invoiceHash: hash, ksefNumber: "ksef-1", status: { code: 200 } }] });
  const submission = submitOnce(input(id, client));
  await entered;
  assert.equal((await reconcileAttempt(id, client)).state, "accepted");
  release();
  await submission;
  const result = await pool.query("select i.ksef_status, a.state from invoices i join ksef_attempts a on a.invoice_id=i.id where i.id=$1", [id]);
  assert.deepEqual(result.rows[0], { ksef_status: "accepted", state: "accepted" });
});

test("legacy failed sends are not treated as new invoices", async () => {
  const id = await invoice();
  await pool.query("insert into audit_logs(actor_id,action,entity_type,entity_id) values (1,'ksef.send_error','invoice',$1)", [id]);
  let called = false;
  assert.equal((await submitOnce(input(id, transport({ send: async () => { called = true; return "invoice-1"; } })))).state, "blocked");
  assert.equal(called, false);
});

test("failure before session and rejected result both block another send", async () => {
  const a = await invoice();
  assert.equal((await submitOnce(input(a, transport({ open: async () => { throw new Error("timeout"); } })))).state, "unknown");
  assert.equal((await reconcileAttempt(a, transport())).state, "unknown");
  assert.equal((await submitOnce(input(a, transport()))).state, "blocked");
  const b = await invoice();
  await submitOnce(input(b, transport()));
  const rejected = transport({ list: async () => [{ referenceNumber: "invoice-1", invoiceHash: hash, status: { code: 440 } }] });
  assert.equal((await reconcileAttempt(b, rejected)).state, "rejected");
  assert.equal((await submitOnce(input(b, transport()))).state, "blocked");
});

test.after(async () => { await pool.end(); });

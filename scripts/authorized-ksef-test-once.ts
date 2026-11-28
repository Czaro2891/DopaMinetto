/** One explicitly authorized synthetic TEST invoice, through the real app API. */
import "dotenv/config";
import { createHash, randomBytes } from "node:crypto";
import { pool } from "../src/db";
import { encryptKsefToken } from "../src/lib/ksef-config";

async function main() {

const invoiceId = "e9c550b2-1000-4000-8000-000000000001";
const customerId = "e9c550b2-1000-4000-8000-000000000002";
const nip = (process.env.TEST_KSEF_NIP ?? "").replace(/[\s-]/g, "");
const token = process.env.TEST_KSEF_TOKEN ?? "";
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
if (process.env.KSEF_TEST_ONCE !== "yes" || dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "55439" || dbUrl.pathname !== "/dopaminetto_live_test_once" || !/^\d{10}$/.test(nip) || !token) {
  throw new Error("Requires explicit one-shot TEST authorization and the dedicated local test database.");
}
const cookieToken = randomBytes(32).toString("base64url");
const cookieHash = createHash("sha256").update(cookieToken).digest("hex");
const client = await pool.connect();
try {
  await client.query("BEGIN");
  const prior = await client.query("select (select count(*) from invoices) as invoices, (select count(*) from ksef_attempts) as attempts");
  if (prior.rows[0].invoices !== "0" || prior.rows[0].attempts !== "0") throw new Error("The dedicated test database is not empty; refusing to submit again.");
  await client.query("insert into app_users(id,full_name,password_hash) values(1,$1,$2)", ["Użytkownik testowy", "unused"]);
  await client.query("insert into app_sessions(user_id,token_hash,expires_at) values(1,$1,now()+interval '30 minutes')", [cookieHash]);
  await client.query("insert into company_settings(id,company_name,nip,street,postal_code,city,vat_status,ksef_environment,ksef_token) values(1,$1,$2,$3,$4,$5,'ACTIVE','TEST',$6)", ["Syntetyczny sprzedawca TEST", nip, "Testowa 1", "00-001", "Warszawa", encryptKsefToken(token)]);
  const buyerNip = nip === "5250005834" ? "5265877635" : "5250005834";
  await client.query("insert into customers(id,name,nip,street,postal_code,city) values($1,$2,$3,$4,$5,$6)", [customerId, "Syntetyczny nabywca TEST", buyerNip, "Testowa 2", "00-002", "Warszawa"]);
  const items = [{ description: "Syntetyczna usługa testowa", quantity: "1", unit: "usł.", unitPriceNet: "1.00", vatRate: 23, netAmount: "1.00", vatAmount: "0.23", grossAmount: "1.23" }];
  const date = new Date().toISOString().slice(0, 10);
  const number = `TEST-${date}-${randomBytes(4).toString("hex")}`;
  await client.query("insert into invoices(id,number,customer_id,issue_date,sale_date,due_date,status,net_total,vat_total,gross_total,items,idempotency_key,created_by,approved_at) values($1,$2,$3,$4,$4,$4,'approved',1,0.23,1.23,$5,$6,1,now())", [invoiceId, number, customerId, date, JSON.stringify(items), "authorized-test-once-20261128"]);
  await client.query("COMMIT");
  console.log(JSON.stringify({ stage: "prepared", invoiceNumber: number, invoiceId }));
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally { client.release(); }

try {
  const headers = { Cookie: `magdalena_session=${cookieToken}`, "Content-Type": "application/json" };
  // Exactly one POST to submit. Never retry, including on timeout or HTTP errors.
  try {
    const response = await fetch("http://127.0.0.1:31379/api/ksef/submit", { method: "POST", headers, body: JSON.stringify({ invoiceId, confirm: true }), signal: AbortSignal.timeout(120000) });
    const body = await response.json();
    console.log(JSON.stringify({ stage: "submit", httpStatus: response.status, code: body.code, state: body.state, message: body.message }));
  } catch { console.log(JSON.stringify({ stage: "submit", state: "unknown", message: "Brak odpowiedzi; nie ponawiam wysyłki." })); }
  for (let i = 0; i < 18; i++) {
    await new Promise(resolve => setTimeout(resolve, 10000));
    try {
      const response = await fetch(`http://127.0.0.1:31379/api/invoices/${invoiceId}/ksef-status`, { method: "POST", headers, body: "{}", signal: AbortSignal.timeout(40000) });
      const body = await response.json();
      const result = await pool.query("select a.state,a.status_code,a.session_reference,a.invoice_reference,i.ksef_number,(i.ksef_upo is not null) as has_upo from ksef_attempts a join invoices i on i.id=a.invoice_id where i.id=$1", [invoiceId]);
      console.log(JSON.stringify({ stage: "status", httpStatus: response.status, status: body.status, record: result.rows[0] ?? null }));
      if (result.rows[0]?.state === "rejected" || (result.rows[0]?.state === "accepted" && result.rows[0]?.has_upo)) break;
      if (!result.rows.length || !result.rows[0].session_reference) break;
    } catch { console.log(JSON.stringify({ stage: "status", state: "unknown" })); }
  }
} finally {
  await pool.query("update company_settings set ksef_token = null where id=1");
  await pool.query("delete from app_sessions where token_hash=$1", [cookieHash]);
  await pool.end();
}
}

main().catch(error => { console.error("Test przerwany:", error instanceof Error ? error.message : "nieznany błąd"); process.exitCode = 1; });

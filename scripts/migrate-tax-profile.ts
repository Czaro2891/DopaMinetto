import { Client } from "pg";
import dotenv from "dotenv";

dotenv.config();

const client = new Client({
  connectionString: process.env.DATABASE_URL || "postgresql://magdalena:magdalena_ksef_secure_pass_2026@127.0.0.1:5435/magdalena_ksef",
});

async function run() {
  await client.connect();
  const res = await client.query("SELECT id, vat_status, income_tax_form FROM company_settings WHERE id = 1");
  const row = res.rows[0];
  console.log("Before migration:", row);

  let newVatStatus = "UNKNOWN";
  if (row?.vat_status === "active" || row?.vat_status === "ACTIVE") newVatStatus = "ACTIVE";
  else if (row?.vat_status === "exempt" || row?.vat_status === "EXEMPT") newVatStatus = "EXEMPT";
  else newVatStatus = "UNKNOWN";

  // Zgodnie z wytycznymi dla profilu Magdaleny:
  // income_tax_form = SCALE
  // vat_status = UNKNOWN (nieustalony do czasu potwierdzenia)
  await client.query(
    `UPDATE company_settings 
     SET income_tax_form = 'SCALE',
         vat_status = $1,
         vat_ue_status = COALESCE(vat_ue_status, 'INACTIVE')
     WHERE id = 1`,
    [newVatStatus]
  );

  const after = await client.query("SELECT id, company_name, nip, vat_status, income_tax_form, vat_ue_status FROM company_settings WHERE id = 1");
  console.log("After migration:", after.rows[0]);
  await client.end();
}

run().catch(console.error);


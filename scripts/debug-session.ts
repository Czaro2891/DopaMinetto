import { KsefClient } from "../src/lib/ksef-client";
import dotenv from "dotenv";

dotenv.config();

const nip = process.env.TEST_KSEF_NIP?.replace(/[\s-]/g, "") || process.env.KSEF_NIP?.replace(/[\s-]/g, "") || "1111111111";
const token = process.env.TEST_KSEF_TOKEN || process.env.KSEF_TOKEN || "20261103-EC-4D9212C000-5D59A0C54C-BB|nip-1111111111|f04f0b915c934c808de5734e11ffff7e592600f6caac4890ae736d54de4d839e";

async function main() {
  const client = new KsefClient("TEST");
  const authToken = await client.authenticateWithKsefToken(nip, token);
  
  const sessionRef = "20261107-SO-0A27926000-062FB3BEAD-D4";
  console.log("Session:", sessionRef);
  const status = await client.getSessionStatus(sessionRef, authToken);
  console.log("Status:", JSON.stringify(status, null, 2));

  const invs = await client.getSessionInvoices(sessionRef, authToken);
  console.log("Invoices:", JSON.stringify(invs, null, 2));
}

main().catch(console.error);

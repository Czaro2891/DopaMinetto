import { mkdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { pool } from "../src/db";

async function main() {
  const url = new URL(process.env.DATABASE_URL ?? "postgresql://invalid/invalid");
  if (url.hostname !== "127.0.0.1" || url.port !== "55439" || url.pathname !== "/dopaminetto_live_test_once") throw new Error("Nieprawidłowa baza testowa.");
  const result = await pool.query("select ksef_upo from invoices where id=$1", ["e9c550b2-1000-4000-8000-000000000001"]);
  const upo = result.rows[0]?.ksef_upo;
  if (typeof upo !== "string" || !upo) throw new Error("Brak UPO.");
  const folder = join(process.cwd(), "evidence", "ksef-test");
  await mkdir(folder, { recursive: true });
  const path = join(folder, "upo-20261128.xml");
  await writeFile(path, upo, { encoding: "utf8", flag: "wx" });
  console.log(JSON.stringify({ path, sha256: createHash("sha256").update(upo).digest("hex") }));
}
main().catch(error => { console.error(error instanceof Error ? error.message : "Błąd eksportu UPO"); process.exitCode = 1; }).finally(() => pool.end());

import { eq } from "drizzle-orm";
import { db, pool } from "@/db";
import { companySettings } from "@/db/schema";
import { encryptKsefToken } from "@/lib/ksef-config";

async function main() {
  if (process.env.MIGRATE_KSEF_TOKENS !== "YES") {
    throw new Error("Refusing to migrate. Set MIGRATE_KSEF_TOKENS=YES after backing up the database.");
  }
  const [settings] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
  if (!settings?.ksefToken) return;
  if (settings.ksefToken.startsWith("v1:")) return;
  await db.update(companySettings).set({ ksefToken: encryptKsefToken(settings.ksefToken), updatedAt: new Date() }).where(eq(companySettings.id, 1));
}

main().finally(() => pool.end());

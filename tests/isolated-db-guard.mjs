// These suites mutate data. An explicit opt-in and a local, separately named
// database are required before any test can reach the database.
export function requireIsolatedDatabase() {
  let url;
  try { url = new URL(process.env.DATABASE_URL); } catch { throw new Error("Brak adresu izolowanej bazy testowej."); }
  if (process.env.KSEF_ISOLATED_TEST !== "yes" || !["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/dopaminetto_int_")) {
    throw new Error("Testy integracyjne wymagają lokalnej bazy dopaminetto_int_* i KSEF_ISOLATED_TEST=yes.");
  }
}

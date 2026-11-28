import test from "node:test";
import assert from "node:assert/strict";
import { decryptKsefToken, encryptKsefToken, isKsefProdEnabled, toPublicCompanySettings } from "../src/lib/ksef-config.ts";

const previousKey = process.env.KSEF_TOKEN_ENCRYPTION_KEY;
const previousProd = process.env.ALLOW_KSEF_PROD;
process.env.KSEF_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64url");

test("public settings never expose the KSeF token", () => {
  const result = toPublicCompanySettings({ id: 1, companyName: "Test", ksefToken: "secret-value" });
  assert.equal("ksefToken" in result, false);
  assert.equal(result.ksefTokenConfigured, true);
});

test("KSeF token is encrypted with authenticated encryption", () => {
  const encrypted = encryptKsefToken("token-for-test-only");
  assert.match(encrypted, /^v1:/);
  assert.equal(encrypted.includes("token-for-test-only"), false);
  assert.equal(decryptKsefToken(encrypted), "token-for-test-only");
});

test("production KSeF requires an explicit server flag", () => {
  process.env.ALLOW_KSEF_PROD = "false";
  assert.equal(isKsefProdEnabled(), false);
  process.env.ALLOW_KSEF_PROD = "true";
  assert.equal(isKsefProdEnabled(), true);
});

test.after(() => {
  if (previousKey === undefined) delete process.env.KSEF_TOKEN_ENCRYPTION_KEY;
  else process.env.KSEF_TOKEN_ENCRYPTION_KEY = previousKey;
  if (previousProd === undefined) delete process.env.ALLOW_KSEF_PROD;
  else process.env.ALLOW_KSEF_PROD = previousProd;
});

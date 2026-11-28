import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import {
  derBase64ToPem,
  encryptRsaOaepSha256,
  encryptKsefToken,
  prepareEncryptedInvoicePackage,
} from "../src/lib/ksef-crypto.js";

test("KSeF Crypto: RSA-OAEP SHA-256 and AES-256-CBC encryption flow", async () => {
  // Wygenerowanie testowej pary kluczy RSA 2048 do weryfikacji deszyfrowania
  const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });

  const sampleToken = "AABBCCDD11223344";
  const timestamp = 1750000000000;

  // 1. Test szyfrowania tokenu
  const encryptedPayload = encryptRsaOaepSha256(
    Buffer.from(`${sampleToken}|${timestamp}`, "utf8"),
    publicKey
  );
  assert.ok(encryptedPayload.length > 0);

  // Odszyfrowanie kluczem prywatnym i sprawdzenie integralności
  const decryptedPayload = crypto.privateDecrypt(
    {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    encryptedPayload
  );
  assert.equal(decryptedPayload.toString("utf8"), `${sampleToken}|${timestamp}`);

  // 2. Test pakowania faktury XML
  const testXml = "<Faktura><Kwota>1500.00</Kwota></Faktura>";
  
  const pkg = prepareEncryptedInvoicePackage(testXml, publicKey, "test-key-id");
  assert.equal(pkg.publicKeyId, "test-key-id");
  assert.ok(pkg.encryptedXmlBase64.length > 0);
  assert.ok(pkg.encryptedSymmetricKeyBase64.length > 0);
  assert.equal(pkg.xmlSize, Buffer.from(testXml, "utf8").length);

  // Odszyfrowanie klucza symetrycznego AES
  const decryptedAesKey = crypto.privateDecrypt(
    {
      key: privateKey,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    Buffer.from(pkg.encryptedSymmetricKeyBase64, "base64")
  );
  assert.equal(decryptedAesKey.length, 32);

  // Odszyfrowanie zawartości XML przy użyciu odszyfrowanego klucza AES i wektora IV
  const iv = Buffer.from(pkg.initializationVectorBase64, "base64");
  const decipher = crypto.createDecipheriv("aes-256-cbc", decryptedAesKey, iv);
  decipher.setAutoPadding(true);
  const decryptedXml = Buffer.concat([
    decipher.update(Buffer.from(pkg.encryptedXmlBase64, "base64")),
    decipher.final(),
  ]).toString("utf8");

  assert.equal(decryptedXml, testXml, "Decrypted XML must perfectly match original input");
});

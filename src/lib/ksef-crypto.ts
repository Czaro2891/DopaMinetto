import crypto from "crypto";

export type KsefPublicKeyInfo = {
  certificate: string; // Base64 DER
  certificateId: string;
  publicKeyId: string;
  usage: ("KsefTokenEncryption" | "SymmetricKeyEncryption")[];
};

export type EncryptionPackage = {
  encryptedXmlBase64: string;
  xmlHashBase64: string;
  xmlSize: number;
  encryptedXmlHashBase64: string;
  encryptedXmlSize: number;
  encryptedSymmetricKeyBase64: string;
  initializationVectorBase64: string;
  publicKeyId: string;
};

/**
 * Konwertuje certyfikat w formacie DER Base64 do PEM, aby crypto.publicEncrypt mógł go użyć
 */
export function derBase64ToPem(b64: string): string {
  if (b64.includes("-----BEGIN")) return b64;
  const clean = b64.replace(/\s+/g, "");
  const lines = clean.match(/.{1,64}/g)?.join("\n") ?? clean;
  return `-----BEGIN CERTIFICATE-----\n${lines}\n-----END CERTIFICATE-----\n`;
}

/**
 * Szyfruje dane za pomocą RSA-OAEP SHA-256 (MGF1 SHA-256) przy użyciu certyfikatu X.509
 */
export function encryptRsaOaepSha256(data: Buffer, certPem: string): Buffer {
  return crypto.publicEncrypt(
    {
      key: certPem,
      padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    data
  );
}

/**
 * Szyfruje token KSeF ze znacznikiem czasu z challenge: "{ksefToken}|{timestampMs}"
 */
export function encryptKsefToken(
  token: string,
  timestampMs: number | string,
  certDerBase64: string
): string {
  const payload = Buffer.from(`${token}|${timestampMs}`, "utf8");
  const certPem = derBase64ToPem(certDerBase64);
  const encrypted = encryptRsaOaepSha256(payload, certPem);
  return encrypted.toString("base64");
}

/**
 * Generuje 256-bitowy klucz AES, szyfruje fakturę XML (AES-256-CBC, PKCS#7),
 * a następnie szyfruje klucz symetryczny kluczem publicznym KSeF (SymmetricKeyEncryption).
 */
export function prepareEncryptedInvoicePackage(
  xmlContent: string,
  symmetricCertDerBase64: string,
  publicKeyId: string
): EncryptionPackage {
  const xmlBuffer = Buffer.from(xmlContent, "utf8");
  const xmlSize = xmlBuffer.length;
  const xmlHashBase64 = crypto.createHash("sha256").update(xmlBuffer).digest("base64");

  // Generowanie klucza AES (256-bit = 32B) i IV (128-bit = 16B)
  const aesKey = crypto.randomBytes(32);
  const iv = crypto.randomBytes(16);

  // Szyfrowanie AES-256-CBC z domyślnym PKCS#7 w Node.js crypto
  const cipher = crypto.createCipheriv("aes-256-cbc", aesKey, iv);
  cipher.setAutoPadding(true);
  const encryptedXmlBuffer = Buffer.concat([cipher.update(xmlBuffer), cipher.final()]);

  const encryptedXmlSize = encryptedXmlBuffer.length;
  const encryptedXmlHashBase64 = crypto.createHash("sha256").update(encryptedXmlBuffer).digest("base64");
  const encryptedXmlBase64 = encryptedXmlBuffer.toString("base64");

  // Szyfrowanie klucza symetrycznego kluczem publicznym MF
  const certPem = derBase64ToPem(symmetricCertDerBase64);
  const encryptedKey = encryptRsaOaepSha256(aesKey, certPem);

  return {
    encryptedXmlBase64,
    xmlHashBase64,
    xmlSize,
    encryptedXmlHashBase64,
    encryptedXmlSize,
    encryptedSymmetricKeyBase64: encryptedKey.toString("base64"),
    initializationVectorBase64: iv.toString("base64"),
    publicKeyId,
  };
}

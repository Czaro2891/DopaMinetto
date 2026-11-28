import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const TOKEN_PREFIX = "v1:";

export type PublicCompanySettings<T extends Record<string, unknown>> = Omit<T, "ksefToken"> & {
  ksefTokenConfigured: boolean;
};

export function toPublicCompanySettings<T extends Record<string, unknown>>(settings: T): PublicCompanySettings<T> {
  const { ksefToken, ...publicSettings } = settings as T & { ksefToken?: string | null };
  return { ...publicSettings, ksefTokenConfigured: Boolean(ksefToken) } as PublicCompanySettings<T>;
}

function encryptionKey(): Buffer {
  const value = process.env.KSEF_TOKEN_ENCRYPTION_KEY?.trim();
  if (!value) throw new Error("Brak KSEF_TOKEN_ENCRYPTION_KEY. Token KSeF nie może zostać zapisany.");
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32) throw new Error("KSEF_TOKEN_ENCRYPTION_KEY musi być 32-bajtowym kluczem base64url.");
  return key;
}

export function encryptKsefToken(token: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return `${TOKEN_PREFIX}${iv.toString("base64url")}:${ciphertext.toString("base64url")}:${cipher.getAuthTag().toString("base64url")}`;
}

export function decryptKsefToken(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith(TOKEN_PREFIX)) {
    throw new Error("Token KSeF wymaga migracji do zaszyfrowanego magazynu.");
  }
  const [, ivPart, ciphertextPart, tagPart] = value.split(":");
  if (!ivPart || !ciphertextPart || !tagPart) throw new Error("Nieprawidłowy zaszyfrowany token KSeF.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertextPart, "base64url")), decipher.final()]).toString("utf8");
}

export function isKsefProdEnabled(): boolean {
  return process.env.ALLOW_KSEF_PROD === "true";
}

import { KsefClient, type KsefEnvironment } from "@/lib/ksef-client";
import { prepareEncryptedInvoicePackage, type EncryptionPackage } from "@/lib/ksef-crypto";
import type { AttemptTransport, RemoteInvoice } from "@/lib/ksef-attempts";

export function makeTransport(environment: KsefEnvironment, nip: string, token: string, xml?: string): AttemptTransport {
  const client = new KsefClient(environment);
  let accessToken: string | undefined;
  let pkg: EncryptionPackage | undefined;
  async function auth() { return accessToken ??= await client.authenticateWithKsefToken(nip, token); }
  return {
    async open() {
      if (xml === undefined) throw new Error("Missing XML");
      const access = await auth();
      const cert = (await client.getPublicKeyCertificates()).find((c) => c.usage.includes("SymmetricKeyEncryption"));
      if (!cert) throw new Error("Missing encryption certificate");
      pkg = prepareEncryptedInvoicePackage(xml, cert.certificate, cert.publicKeyId);
      return (await client.openOnlineSession(access, pkg.encryptedSymmetricKeyBase64, pkg.initializationVectorBase64, pkg.publicKeyId)).referenceNumber;
    },
    async send(session) {
      if (!pkg) throw new Error("Missing encryption package");
      const result = await client.sendInvoice(session, await auth(), { invoiceHash: pkg.xmlHashBase64, invoiceSize: pkg.xmlSize, encryptedInvoiceHash: pkg.encryptedXmlHashBase64, encryptedInvoiceSize: pkg.encryptedXmlSize, encryptedInvoiceContent: pkg.encryptedXmlBase64 });
      return result.referenceNumber;
    },
    async close(session) { await client.closeSession(session, await auth()); },
    async list(session) {
      const access = await auth();
      const invoices: RemoteInvoice[] = [];
      const seen = new Set<string>();
      let continuation: string | undefined;
      for (let page = 0; page < 100; page++) {
        const result = await client.getSessionInvoices(session, access, continuation) as { invoices?: RemoteInvoice[]; continuationToken?: string | null };
        if (!Array.isArray(result.invoices)) throw new Error("Invalid KSeF response");
        invoices.push(...result.invoices);
        if (!result.continuationToken) return invoices;
        if (seen.has(result.continuationToken)) throw new Error("Repeated continuation token");
        seen.add(result.continuationToken);
        continuation = result.continuationToken;
      }
      throw new Error("KSeF page limit exceeded");
    },
    async upo(session, reference) { return client.getInvoiceUpo(session, reference, await auth()); },
  };
}

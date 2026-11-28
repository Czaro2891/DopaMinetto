import {
  encryptKsefToken,
  prepareEncryptedInvoicePackage,
  type KsefPublicKeyInfo,
} from "./ksef-crypto";

export const KSEF_ENDPOINTS = {
  TEST: "https://api-test.ksef.mf.gov.pl/v2",
  DEMO: "https://api-demo.ksef.mf.gov.pl/v2",
  PROD: "https://api.ksef.mf.gov.pl/v2",
} as const;

export type KsefEnvironment = keyof typeof KSEF_ENDPOINTS;

export class KsefClient {
  private baseUrl: string;

  constructor(env: KsefEnvironment = "TEST") {
    this.baseUrl = KSEF_ENDPOINTS[env] ?? KSEF_ENDPOINTS.TEST;
  }

  /**
   * 1. Pobranie challenge z KSeF
   */
  async getChallenge(): Promise<{ challenge: string; timestamp: string; timestampMs: number }> {
    const res = await fetch(`${this.baseUrl}/auth/challenge`, {
      method: "POST",
      headers: {
        "X-Error-Format": "problem-details",
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`KSeF Challenge error HTTP ${res.status}: ${err}`);
    }

    const data = (await res.json()) as { challenge: string; timestamp: string };
    const timestampMs = new Date(data.timestamp).getTime();
    return { challenge: data.challenge, timestamp: data.timestamp, timestampMs };
  }

  /**
   * 2. Pobranie certyfikatów kluczy publicznych MF
   */
  async getPublicKeyCertificates(): Promise<KsefPublicKeyInfo[]> {
    const res = await fetch(`${this.baseUrl}/security/public-key-certificates`, {
      headers: { Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      throw new Error(`KSeF Public keys error HTTP ${res.status}`);
    }

    return (await res.json()) as KsefPublicKeyInfo[];
  }

  /**
   * 3. Uwierzytelnienie za pomocą tokena KSeF
   */
  async authenticateWithKsefToken(nip: string, ksefToken: string): Promise<string> {
    const challengeInfo = await this.getChallenge();
    const certs = await this.getPublicKeyCertificates();

    const tokenCert = certs.find((c) => c.usage.includes("KsefTokenEncryption"));
    if (!tokenCert) {
      throw new Error("Nie znaleziono certyfikatu KSeF do szyfrowania tokena (KsefTokenEncryption).");
    }

    const encryptedToken = encryptKsefToken(ksefToken, challengeInfo.timestampMs, tokenCert.certificate);

    const authRes = await fetch(`${this.baseUrl}/auth/ksef-token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Error-Format": "problem-details",
        Accept: "application/json",
      },
      body: JSON.stringify({
        challenge: challengeInfo.challenge,
        contextIdentifier: {
          type: "Nip",
          value: nip,
        },
        encryptedToken,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!authRes.ok) {
      const errBody = await authRes.text();
      throw new Error(`KSeF Auth Token error HTTP ${authRes.status}: ${errBody}`);
    }

    const authData = (await authRes.json()) as {
      referenceNumber: string;
      authenticationToken: {
        token: string;
        validUntil: string;
      };
    };

    if (!authData.authenticationToken?.token) {
      throw new Error("Brak authenticationToken w odpowiedzi KSeF.");
    }

    // Oczekiwanie na status 200 z przekazaniem bearer tokena
    await this.pollAuthStatus(authData.referenceNumber, authData.authenticationToken.token);

    // Wywołanie /auth/token/redeem w celu odebrania właściwego accessToken
    const redeemRes = await fetch(`${this.baseUrl}/auth/token/redeem`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${authData.authenticationToken.token}`,
        "X-Error-Format": "problem-details",
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!redeemRes.ok) {
      const err = await redeemRes.text();
      throw new Error(`KSeF Token Redeem error HTTP ${redeemRes.status}: ${err}`);
    }

    const tokens = (await redeemRes.json()) as {
      accessToken: { token: string };
      refreshToken: { token: string };
    };

    return tokens.accessToken.token;
  }

  /**
   * Oczekiwanie na przetworzenie żądania uwierzytelnienia (status 200)
   */
  private async pollAuthStatus(referenceNumber: string, authToken: string, maxAttempts = 30): Promise<void> {
    for (let i = 0; i < maxAttempts; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const res = await fetch(`${this.baseUrl}/auth/${referenceNumber}`, {
        headers: {
          Authorization: `Bearer ${authToken}`,
          Accept: "application/json",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });

      if (res.ok) {
        const data = (await res.json()) as {
          status?: { code: number; description?: string };
        };
        if (data.status?.code === 200) {
          return;
        }
        if (data.status?.code && data.status.code >= 400) {
          throw new Error(`Uwierzytelnianie KSeF zakończone błędem: ${data.status.description || data.status.code}`);
        }
      }
    }
    throw new Error(`Timeout oczekiwania na aktywację sesji KSeF ref: ${referenceNumber}`);
  }

  /**
   * 4. Otwarcie sesji interaktywnej dla schematu FA (3)
   */
  async openOnlineSession(
    accessToken: string,
    encryptedSymmetricKey: string,
    initializationVector: string,
    publicKeyId: string
  ): Promise<{ referenceNumber: string }> {
    const res = await fetch(`${this.baseUrl}/sessions/online`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Error-Format": "problem-details",
        Accept: "application/json",
      },
      body: JSON.stringify({
        formCode: {
          systemCode: "FA (3)",
          schemaVersion: "1-0E",
          value: "FA",
        },
        encryption: {
          encryptedSymmetricKey,
          initializationVector,
          publicKeyId,
        },
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`KSeF Open Session error HTTP ${res.status}: ${err}`);
    }

    const data = (await res.json()) as { referenceNumber: string };
    return data;
  }

  /**
   * 5. Wysłanie zaszyfrowanej faktury
   */
  async sendInvoice(
    sessionReferenceNumber: string,
    accessToken: string,
    pkg: {
      invoiceHash: string;
      invoiceSize: number;
      encryptedInvoiceHash: string;
      encryptedInvoiceSize: number;
      encryptedInvoiceContent: string;
    }
  ): Promise<{ referenceNumber: string }> {
    const res = await fetch(`${this.baseUrl}/sessions/online/${encodeURIComponent(sessionReferenceNumber)}/invoices`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
        "X-Error-Format": "problem-details",
        Accept: "application/json",
      },
      body: JSON.stringify(pkg),
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      const err = await res.text();
      throw new Error(`KSeF Send Invoice error HTTP ${res.status}: ${err}`);
    }

    const data = (await res.json()) as { referenceNumber: string };
    return data;
  }

  /**
   * 6. Sprawdzenie statusu sesji i faktur
   */
  async getSessionStatus(sessionReferenceNumber: string, accessToken: string) {
    const res = await fetch(`${this.baseUrl}/sessions/${sessionReferenceNumber}`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      throw new Error(`KSeF Get Session Status error HTTP ${res.status}`);
    }

    return await res.json();
  }

  /**
   * 7. Pobranie listy faktur w sesji (z nadanymi numerami KSeF)
   */
  async getSessionInvoices(sessionReferenceNumber: string, accessToken: string, continuationToken?: string) {
    const res = await fetch(`${this.baseUrl}/sessions/${encodeURIComponent(sessionReferenceNumber)}/invoices?pageSize=100`, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
        ...(continuationToken ? { "x-continuation-token": continuationToken } : {}),
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      throw new Error(`KSeF Get Invoices error HTTP ${res.status}`);
    }

    return await res.json();
  }

  /**
   * 8. Zamknięcie sesji
   */
  async closeSession(sessionReferenceNumber: string, accessToken: string): Promise<void> {
    const res = await fetch(`${this.baseUrl}/sessions/online/${encodeURIComponent(sessionReferenceNumber)}/close`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`KSeF Close Session error HTTP ${res.status}`);
  }

  /**
   * 9. Pobranie UPO faktury
   */
  async getInvoiceUpo(
    sessionReferenceNumber: string,
    invoiceReferenceNumber: string,
    accessToken: string
  ): Promise<string> {
    const res = await fetch(
      `${this.baseUrl}/sessions/${encodeURIComponent(sessionReferenceNumber)}/invoices/${encodeURIComponent(invoiceReferenceNumber)}/upo`,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/xml",
        },
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      }
    );

    if (!res.ok) {
      throw new Error(`KSeF Get UPO error HTTP ${res.status}`);
    }

    return await res.text();
  }

  /**
   * 9. Kompleksowy przepływ: wysyłka faktury XML i odbiór numeru KSeF
   */
  async submitInvoiceFlow(
    nip: string,
    ksefToken: string,
    xmlContent: string
  ): Promise<{
    invoiceReferenceNumber: string;
    sessionReferenceNumber: string;
  }> {
    // A. Uwierzytelnienie
    const accessToken = await this.authenticateWithKsefToken(nip, ksefToken);

    // B. Przygotowanie paczki szyfrowanej
    const certs = await this.getPublicKeyCertificates();
    const symmCert = certs.find((c) => c.usage.includes("SymmetricKeyEncryption"));
    if (!symmCert) throw new Error("Brak certyfikatu SymmetricKeyEncryption.");

    const pkg = prepareEncryptedInvoicePackage(xmlContent, symmCert.certificate, symmCert.publicKeyId);

    // C. Otwarcie sesji
    const session = await this.openOnlineSession(
      accessToken,
      pkg.encryptedSymmetricKeyBase64,
      pkg.initializationVectorBase64,
      pkg.publicKeyId
    );

    // D. Wysłanie faktury
    const sendRes = await this.sendInvoice(session.referenceNumber, accessToken, {
      invoiceHash: pkg.xmlHashBase64,
      invoiceSize: pkg.xmlSize,
      encryptedInvoiceHash: pkg.encryptedXmlHashBase64,
      encryptedInvoiceSize: pkg.encryptedXmlSize,
      encryptedInvoiceContent: pkg.encryptedXmlBase64,
    });

    return {
      invoiceReferenceNumber: sendRes.referenceNumber,
      sessionReferenceNumber: session.referenceNumber,
    };
  }
}


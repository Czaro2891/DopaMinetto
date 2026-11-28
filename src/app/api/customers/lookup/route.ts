import { NextResponse } from "next/server";
import { isValidPolishNip } from "@/lib/money";
import { apiUser, unauthorizedResponse } from "@/lib/api";
import { takePersistentRateLimit } from "@/lib/security";

export const dynamic = "force-dynamic";

async function fetchFromVatLp(nip: string) {
  // Free VAT‑LP endpoint does not require an API key – you can replace
  // this with any commercial provider (e.g. GUS, Chiron) and put its
  // key in the environment variable NIP_API_KEY.
  const apiKey = process.env.NIP_API_KEY || "";
  const baseUrl = apiKey ? "https://api.example.com/v1/nip/" : "https://wl-api.vatl.pl/api/v1/nip/";
  const url = `${baseUrl}${nip}`;

  const resp = await fetch(url, {
    method: "GET",
    headers: apiKey ? { "Authorization": `Bearer ${apiKey}` } : {},
    signal: AbortSignal.timeout(5_000),
  });

  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`NIP API error ${resp.status}: ${txt}`);
  }
  return resp.json(); // → { nazwa: string, ulica: string, kod_pocztowy: string, miasto: string }
}

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  if (!await takePersistentRateLimit(`nip-lookup:${user.id}`, 60, 60_000)) return NextResponse.json({ error: "Zbyt wiele wyszukiwań. Spróbuj ponownie za minutę." }, { status: 429 });
  const { searchParams } = new URL(request.url);
  const nip = searchParams.get("nip") ?? "";

  // 1️⃣  Basic validation – must be exactly 10 digits
  const cleanNip = nip.replace(/\s+/g, "");
  if (!/^\d{10}$/.test(cleanNip)) {
    return NextResponse.json({ error: "NIP musi składać się z 10 cyfr." }, { status: 400 });
  }

  // 2️⃣  Checksum validation (reuse existing helper)
  if (!isValidPolishNip(cleanNip)) {
    return NextResponse.json({ error: "NIP ma nieprawidłową sumę kontrolną." }, { status: 400 });
  }

  try {
    const data = await fetchFromVatLp(cleanNip);
    return NextResponse.json({
      name: data.nazwa ?? null,
      street: data.ulica ?? null,
      postalCode: data.kod_pocztowy ?? null,
      city: data.miasto ?? null,
    });
  } catch (e: any) {
    console.error("NIP lookup error:", e);
    return NextResponse.json({ error: e.message ?? "Nie udało się pobrać danych NIP." }, { status: 502 });
  }
}

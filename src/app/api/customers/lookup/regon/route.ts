import { NextResponse } from "next/server";
import { isValidPolishRegon } from "@/lib/regon";
import { apiUser, unauthorizedResponse } from "@/lib/api";
import { takePersistentRateLimit } from "@/lib/security";

export const dynamic = "force-dynamic";

/**
 * Wywołuje oficjalny endpoint wyszukiwania REGON z API stat.gov.pl:
 *   GET /api/search/regon/{regon}
 * Zwraca { name, street, postalCode, city } na podstawie pola `subject` w odpowiedzi.
 * Wymagana jest data (data ważności wyszukiwania), domyślnie podajemy dzisiejszą datę.
 */
async function fetchRegonFromApi(regon: string, dateStr?: string) {
  // Bazowy endpoint – warto dostroić pod swój deploy lub proxy.
  const baseUrl = "https://api.stat.gov.pl/Home/RegonApi";
  const url = new URL(`/api/search/regon/${encodeURIComponent(regon)}`, baseUrl);
  // parametr date jest wymagany – jeśli nie podamy, użyjemy dzisiejszej daty YYYY-MM-DD
  const d = dateStr || new Date().toISOString().slice(0, 10);
  url.searchParams.set("date", d);

  const resp = await fetch(url.toString(), {
    method: "GET",
    headers: {
      // Jeśli API wymaga klucza, wklej go jako nagłówek:
      // "Authorization": `Bearer ${process.env.REGON_API_KEY}`
    },
    signal: AbortSignal.timeout(5_000),
  });

  if (!resp.ok) {
    const txt = await resp.text();
    throw new Error(`REGON API error ${resp.status}: ${txt}`);
  }
  const data = await resp.json(); // Zgodnie ze schematem: EntityResponseDto

  const subject = data?.result?.subject;
  if (!subject) {
    throw new Error("Brak danych o podmiocie w odpowiedzi REGON.");
  }

  // Adres w REGON ma format: "ul/ Chmielna 85/87 00-805 Warszawa"
  // Parsujemy go na oddzielne pola (można dostroić wzór pod własne needy).
  const addressMatch = subject.residenceAddress?.match(
    /^ul\/\s*(.+?)\s+(\d{2}-\d{3})\s+(.+)$/
  );
  const street = addressMatch ? addressMatch[1] : null;
  const postalCode = addressMatch ? addressMatch[2] : null;
  const city = addressMatch ? addressMatch[3] : null;

  return {
    name: subject.name ?? null,
    street,
    postalCode,
    city,
  };
}

export async function GET(request: Request) {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  if (!await takePersistentRateLimit(`regon-lookup:${user.id}`, 60, 60_000)) return NextResponse.json({ error: "Zbyt wiele wyszukiwań. Spróbuj ponownie za minutę." }, { status: 429 });
  const { searchParams } = new URL(request.url);
  const regon = searchParams.get("regon") ?? "";

  // 1️⃣ Walidacja formatu – REGON ma 9 lub 14 cyfr (sprawdź helper)
  const cleanRegon = regon.replace(/\s+/g, "");
  if (!/^\d{9}$/.test(cleanRegon) && !/^\d{14}$/.test(cleanRegon)) {
    return NextResponse.json(
      { error: "REGON musi składać się z 9 lub 14 cyfr." },
      { status: 400 }
    );
  }

  // 2️⃣ Walidacja sumy kontrolnej (korzystamy z istniejącego helpersa)
  if (!isValidPolishRegon(cleanRegon)) {
    return NextResponse.json(
      { error: "REGON ma nieprawidłową sumę kontrolną." },
      { status: 400 }
    );
  }

  try {
    const data = await fetchRegonFromApi(cleanRegon);
    return NextResponse.json(data);
  } catch (e: any) {
    console.error("REGON lookup error:", e);
    return NextResponse.json(
      { error: e.message ?? "Nie udało się pobrać danych REGON." },
      { status: 502 }
    );
  }
}

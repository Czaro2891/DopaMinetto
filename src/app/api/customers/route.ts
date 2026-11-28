import { desc } from "drizzle-orm";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { apiUser, audit, badRequest, unauthorizedResponse } from "@/lib/api";
import { isSameOriginRequest, csrfErrorResponse } from "@/lib/security";
import { isValidPolishNip } from "@/lib/money";

export const dynamic = "force-dynamic";

const field = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const rows = await db.select().from(customers).orderBy(desc(customers.createdAt));
  return Response.json(rows, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  let data: Record<string, unknown>;
  try { data = await request.json() as Record<string, unknown>; } catch { return badRequest("Nieprawidłowy format danych."); }

  const name = field(data.name, 180);
  const rawNip = field(data.nip, 20).replace(/[\s-]/g, "");
  const email = field(data.email, 254) || null;
  if (name.length < 2) return badRequest("Nazwa kontrahenta jest wymagana.");
  if (rawNip && !isValidPolishNip(rawNip)) return badRequest("Nieprawidłowy NIP — sprawdź 10 cyfr i sumę kontrolną.");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return badRequest("Podaj prawidłowy adres e-mail.");

  try {
    const [created] = await db.insert(customers).values({
      name,
      nip: rawNip || null,
      street: field(data.street, 180) || null,
      postalCode: field(data.postalCode, 12) || null,
      city: field(data.city, 100) || null,
      email,
      countryCode: field(data.countryCode, 2).toUpperCase() || "PL",
    }).returning();
    await audit(user.id, "customer.created", "customer", created.id);
    return Response.json(created, { status: 201 });
  } catch {
    return badRequest("Nie udało się zapisać kontrahenta. NIP może być już przypisany.", 409);
  }
}

import { desc } from "drizzle-orm";
import { db } from "@/db";
import { services } from "@/db/schema";
import { apiUser, audit, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { minorToDecimal, parseDecimalToMinor } from "@/lib/money";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  return Response.json(await db.select().from(services).orderBy(desc(services.createdAt)), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  let data: Record<string, unknown>;
  try { data = await request.json() as Record<string, unknown>; } catch { return badRequest("Nieprawidłowy format danych."); }
  const name = typeof data.name === "string" ? data.name.trim() : "";
  const unit = typeof data.unit === "string" ? data.unit.trim().slice(0, 32) : "usł.";
  const vatRate = Number(data.vatRate);
  if (name.length < 2 || name.length > 180) return badRequest("Nazwa usługi musi mieć od 2 do 180 znaków.");
  if (![0, 5, 8, 23].includes(vatRate)) return badRequest("Wybierz stawkę 0%, 5%, 8% lub 23%.");
  let netPrice: string;
  try { netPrice = (Number(parseDecimalToMinor(String(data.netPrice))) / 100).toFixed(2); } catch { return badRequest("Podaj prawidłową cenę netto."); }
  const [created] = await db.insert(services).values({ name, unit: unit || "usł.", netPrice, vatRate }).returning();
  await audit(user.id, "service.created", "service", created.id);
  return Response.json(created, { status: 201 });
}

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { services } from "@/db/schema";
import { apiUser, audit, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { minorToDecimal, parseDecimalToMinor } from "@/lib/money";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  let data: Record<string, unknown>;
  try { data = await request.json() as Record<string, unknown>; } catch { return badRequest("Nieprawidłowy format danych."); }
  const update: Partial<typeof services.$inferInsert> = { updatedAt: new Date() };
  if (typeof data.name === "string") {
    const name = data.name.trim();
    if (name.length < 2 || name.length > 180) return badRequest("Nazwa usługi musi mieć od 2 do 180 znaków.");
    update.name = name;
  }
  if (typeof data.unit === "string") update.unit = data.unit.trim().slice(0, 32) || "usł.";
  if (data.vatRate !== undefined) {
    const rate = Number(data.vatRate);
    if (![0, 5, 8, 23].includes(rate)) return badRequest("Nieobsługiwana stawka VAT.");
    update.vatRate = rate;
  }
  if (data.netPrice !== undefined) {
    try { update.netPrice = minorToDecimal(parseDecimalToMinor(String(data.netPrice))); } catch { return badRequest("Nieprawidłowa cena."); }
  }
  if (typeof data.active === "boolean") update.active = data.active;
  const [saved] = await db.update(services).set(update).where(eq(services.id, id)).returning();
  if (!saved) return badRequest("Nie znaleziono usługi.", 404);
  await audit(user.id, "service.updated", "service", id);
  return Response.json(saved);
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  const [saved] = await db.update(services).set({ active: false, updatedAt: new Date() }).where(eq(services.id, id)).returning({ id: services.id });
  if (!saved) return badRequest("Nie znaleziono usługi.", 404);
  await audit(user.id, "service.archived", "service", id);
  return Response.json({ ok: true });
}

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { customers } from "@/db/schema";
import { apiUser, audit, badRequest, unauthorizedResponse } from "@/lib/api";
import { csrfErrorResponse, isSameOriginRequest } from "@/lib/security";
import { isValidPolishNip } from "@/lib/money";

export async function PATCH(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  let data: Record<string, unknown>;
  try { data = await request.json() as Record<string, unknown>; } catch { return badRequest("Nieprawidłowy format danych."); }
  const update: Partial<typeof customers.$inferInsert> = { updatedAt: new Date() };
  if (typeof data.name === "string") {
    const name = data.name.trim();
    if (name.length < 2 || name.length > 180) return badRequest("Nazwa musi mieć od 2 do 180 znaków.");
    update.name = name;
  }
  if (typeof data.nip === "string") {
    const nip = data.nip.trim().replace(/[\s-]/g, "");
    if (nip && !isValidPolishNip(nip)) return badRequest("Nieprawidłowy NIP.");
    update.nip = nip || null;
  }
  for (const [input, column, max] of [["street", "street", 180], ["postalCode", "postalCode", 12], ["city", "city", 100], ["email", "email", 254]] as const) {
    if (typeof data[input] === "string") {
      const value = data[input].trim().slice(0, max);
      if (input === "email" && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return badRequest("Nieprawidłowy adres e-mail.");
      Object.assign(update, { [column]: value || null });
    }
  }
  try {
    const [saved] = await db.update(customers).set(update).where(eq(customers.id, id)).returning();
    if (!saved) return badRequest("Nie znaleziono kontrahenta.", 404);
    await audit(user.id, "customer.updated", "customer", id);
    return Response.json(saved);
  } catch {
    return badRequest("Nie udało się zaktualizować kontrahenta. NIP może być już przypisany.", 409);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  if (!isSameOriginRequest(request)) return csrfErrorResponse();
  const user = await apiUser();
  if (!user) return unauthorizedResponse();
  const { id } = await context.params;
  try {
    const [deleted] = await db.delete(customers).where(eq(customers.id, id)).returning({ id: customers.id });
    if (!deleted) return badRequest("Nie znaleziono kontrahenta.", 404);
    await audit(user.id, "customer.deleted", "customer", id);
    return Response.json({ ok: true });
  } catch {
    return badRequest("Kontrahent ma historię faktur i nie może zostać usunięty.", 409);
  }
}

import { db } from "@/db";
import { auditLogs } from "@/db/schema";
import { getAuthenticatedUser, unauthorizedResponse } from "@/lib/security";

export async function apiUser() {
  return getAuthenticatedUser();
}

export { unauthorizedResponse };

export async function audit(
  actorId: number,
  action: string,
  entityType: string,
  entityId: string | null = null,
  metadata: Record<string, string | number | boolean | null> = {},
) {
  await db.insert(auditLogs).values({ actorId, action, entityType, entityId, metadata });
}

export function badRequest(message: string, status = 400) {
  return Response.json({ error: message }, { status });
}

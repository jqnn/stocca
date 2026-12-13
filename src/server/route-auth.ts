import "server-only";

import { auth } from "~/server/auth";
import { db } from "~/server/db";

/**
 * The signed-in, active user of a route handler request (file downloads),
 * or null. Same check as `protectedProcedure`.
 */
export async function getRouteUser() {
  const session = await auth();
  const id = Number(session?.user.id);
  if (!session || !Number.isInteger(id)) return null;
  return db.user.findUnique({
    where: { id, active: true },
    select: { id: true, role: true },
  });
}

export function unauthorized() {
  return new Response("Unauthorized", { status: 401 });
}

export function badRequest(message = "Bad request") {
  return new Response(message, { status: 400 });
}

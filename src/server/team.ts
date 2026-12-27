import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";

const u = schema.users;

export async function listTeam(companyId: string) {
  return db
    .select({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      permissions: u.permissions,
      active: u.active,
      mustChangePassword: u.mustChangePassword,
      lastLoginAt: u.lastLoginAt,
      hasRecoveryCode: sql<boolean>`${u.recoveryCodeHash} is not null`,
      createdAt: u.createdAt,
    })
    .from(u)
    .where(eq(u.companyId, companyId))
    .orderBy(asc(u.name));
}

export type TeamRow = Awaited<ReturnType<typeof listTeam>>[number];

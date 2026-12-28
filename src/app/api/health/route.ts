import { sql } from "drizzle-orm";
import { db } from "@/db";

export const dynamic = "force-dynamic";

/** Usado pelo Docker/Caddy e por monitoramento (ex.: UptimeRobot grátis). */
export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return Response.json({ ok: true, db: "ok", time: new Date().toISOString() });
  } catch {
    return Response.json({ ok: false, db: "erro" }, { status: 503 });
  }
}

import "server-only";
import { count, sql, type SQL } from "drizzle-orm";
import type { AnyPgColumn, PgSelect, PgTable } from "drizzle-orm/pg-core";
import { db } from "@/db";

export type Page = { limit: number; offset: number };

export function fromPage<T extends PgSelect>(query: T, page: Page) {
  return query.limit(page.limit).offset(page.offset);
}

export async function countRows(table: PgTable, where: SQL | undefined): Promise<number> {
  const [row] = await db.select({ n: count() }).from(table).where(where);
  return row.n;
}

const ACCENTED = "áàâãäéèêëíìîïóòôõöúùûüçñ";
const PLAIN = "aaaaaeeeeiiiiooooouuuucn";

/** Coluna em minúsculas e sem acento, no mesmo formato de `normalizeText` (não depende de extensão do Postgres). */
export function plain(column: AnyPgColumn) {
  return sql`translate(lower(${column}), ${ACCENTED}, ${PLAIN})`;
}

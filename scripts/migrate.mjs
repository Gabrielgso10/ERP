// Aplica as migrações de ./drizzle usando só dependências de produção
// (drizzle-orm + pg). Usado pelo serviço "migrate" do docker-compose.prod.yml.
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL não definida.");
  process.exit(1);
}
const pool = new pg.Pool({ connectionString: url });
try {
  await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  console.log("Migrações aplicadas.");
} finally {
  await pool.end();
}

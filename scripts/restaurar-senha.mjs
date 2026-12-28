// Último recurso: o único dono esqueceu a senha e não tem o código de recuperação. Cria uma senha
// provisória, desbloqueia e registra no histórico da pessoa. Só quem tem acesso ao servidor consegue rodar.
//   docker compose -f docker-compose.prod.yml run --rm migrate node scripts/restaurar-senha.mjs EMAIL
import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import pg from "pg";

const email = process.argv[2]?.trim().toLowerCase();
if (!process.env.DATABASE_URL || !email) {
  console.error("Uso: DATABASE_URL=... node scripts/restaurar-senha.mjs EMAIL");
  process.exit(1);
}
const ALPHABET = "abcdefghjkmnpqrstvwxyz";
const pick = (chars, n) => Array.from({ length: n }, () => chars[randomInt(chars.length)]).join("");
const password = `${pick(ALPHABET, 5)}-${pick(ALPHABET, 5)}-${pick("23456789", 4)}`;

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  await client.query("begin");
  const { rows } = await client.query(
    `update users set password_hash = $1, must_change_password = true, session_version = session_version + 1,
            recovery_code_hash = null
      where email = $2 returning id, company_id, name, active`,
    [await bcrypt.hash(password, 10), email],
  );
  const user = rows[0];
  if (!user) throw new Error("Nenhum usuário com este e-mail.");
  await client.query(
    `delete from login_attempts where key in ($1, $2) or starts_with(key, $3) or starts_with(key, $4)`,
    [`email:${email}`, `senha:${user.id}`, `email+ip:${email}|`, `aparelho:${user.id}|`],
  );
  await client.query(`insert into access_events (company_id, user_id, event) values ($1, $2, 'senha_servidor')`, [user.company_id, user.id]);
  await client.query("commit");
  console.log(`Senha provisória de ${user.name}: ${password}`);
  console.log("Ela será trocada no próximo acesso. O código de recuperação anterior, se havia, não vale mais.");
  if (!user.active) console.log("Atenção: este acesso está desativado; outro dono precisa reativar em Equipe.");
} catch (err) {
  await client.query("rollback");
  console.error(err.message);
  process.exitCode = 1;
} finally {
  await client.end();
}

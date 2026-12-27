#!/usr/bin/env bash
# Ensaio isolado. Não aceita URL, volume ou arquivo de backup externo.
set -euo pipefail
cd "$(dirname "$0")/.."
container=$(docker run -d --rm --network none --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_HOST_AUTH_METHOD=trust -e POSTGRES_USER=erp -e POSTGRES_DB=origem postgres:16-alpine)
trap 'docker rm -f "$container" >/dev/null' EXIT

db() { docker exec -i "$container" "$@"; }
sql() { db psql -X -qAt -v ON_ERROR_STOP=1 -U erp -d "$1"; }

# O servidor temporário do initdb só escuta no socket local.
for i in {1..60}; do
  if db pg_isready -h 127.0.0.1 -U erp -d origem >/dev/null; then break; fi
  sleep 1
done
db pg_isready -h 127.0.0.1 -U erp -d origem
db createdb -U erp destino
for file in drizzle/[0-9]*.sql; do
  sql origem < "$file"
done
sql origem <<'SQL'
INSERT INTO companies (name) VALUES ('Padaria A'), ('Padaria B');
INSERT INTO products (company_id, name, sku, price_cents, stock_qty)
SELECT id, 'Pão francês', 'PAO', CASE WHEN name='Padaria A' THEN 1690 ELSE 1750 END,
       CASE WHEN name='Padaria A' THEN 1.250 ELSE 9.875 END FROM companies;
SQL

snapshot() {
  sql "$1" <<'SQL'
SELECT count(*) FROM pg_tables WHERE schemaname='public';
SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace;
SELECT c.name, p.id, p.company_id, p.name, p.sku, p.price_cents, p.stock_qty
FROM products p JOIN companies c ON c.id=p.company_id ORDER BY c.name;
SQL
}
before=$(snapshot origem)
[[ "$before" == *'Padaria A|'*'|1690|1.250'* && "$before" == *'Padaria B|'*'|1750|9.875' ]]
db pg_dump -U erp -d origem -Fc -f /tmp/erp.dump
restore() {
  db pg_restore -U erp -d destino --single-transaction --exit-on-error --clean --if-exists "$1"
}
restore /tmp/erp.dump
[[ "$(snapshot destino)" == "$before" ]]
# Repetir em destino já populado precisa desfazer alterações sem duplicar registros.
sql destino <<< 'UPDATE products SET stock_qty=0;'
[[ "$(snapshot destino)" != "$before" ]]
restore /tmp/erp.dump
[[ "$(snapshot destino)" == "$before" ]]
# Interromper um arquivo depois do catálogo testa a reversão da limpeza inicial.
db sh -ec 'head -c "$(( $(wc -c < /tmp/erp.dump) * 9 / 10 ))" /tmp/erp.dump > /tmp/incompleto.dump'
if failure=$(restore /tmp/incompleto.dump 2>&1); then
  echo "Erro: a restauração aceitou um arquivo truncado." >&2
  exit 1
fi
[[ "$(snapshot destino)" == "$before" ]]
[[ "$failure" == *"pg_restore: error:"* ]] || { echo "$failure" >&2; exit 1; }
echo "Restauração, repetição e rejeição de arquivo truncado OK: tabelas, restrições, empresas, produtos, preços e saldos."

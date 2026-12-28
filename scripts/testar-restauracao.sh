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

-- Mesmos números nas duas empresas. Valores, pagamentos e pendências distintos.
INSERT INTO cash_registers (company_id) SELECT id FROM companies;
INSERT INTO sales (company_id, number, cash_register_id, subtotal_cents, total_cents)
SELECT p.company_id, 1, r.id, p.price_cents, p.price_cents
FROM products p JOIN cash_registers r USING (company_id);
INSERT INTO sale_items (company_id, sale_id, kind, product_id, description, quantity, unit_price_cents, total_cents)
SELECT s.company_id, s.id, 'product', p.id, p.name, 1, p.price_cents, s.total_cents
FROM sales s JOIN products p USING (company_id);
INSERT INTO sale_payments (company_id, sale_id, method, amount_cents)
SELECT company_id, id, 'pix', total_cents - 90 FROM sales;
INSERT INTO sale_payments (company_id, sale_id, method, amount_cents)
SELECT company_id, id, 'dinheiro', 90 FROM sales;
INSERT INTO fiscal_sequences (company_id, kind, series, environment, last_number)
SELECT id, 'nfce', '1', 'homologacao', CASE WHEN name='Padaria A' THEN 1 ELSE 3 END FROM companies;
-- Apenas marcadores sintéticos de armazenamento, sem emissor ou certificado.
INSERT INTO fiscal_documents (company_id, sale_id, kind, environment, status, series, number,
                              total_cents, payload, needs_check, cancel_event)
SELECT s.company_id, s.id, 'nfce', 'homologacao', 'autorizado', '1', 1, s.total_cents,
       jsonb_build_object('nfceJsonV1', '{"idLote":1,"indSinc":1,"NFe":[]}'),
       c.name='Padaria A',
       CASE WHEN c.name='Padaria A' THEN jsonb_build_object('lote', 1, 'tipo', '110111') END
FROM sales s JOIN companies c ON c.id=s.company_id;
SQL

snapshot() {
  sql "$1" <<'SQL'
SELECT count(*) FROM pg_tables WHERE schemaname='public';
SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace;
SELECT c.name, s.id, s.company_id, r.id, i.product_id, i.total_cents, s.total_cents,
       f.status, f.needs_check, f.cancel_event, f.payload, f.number, seq.last_number
FROM sales s
JOIN companies c ON c.id=s.company_id
JOIN cash_registers r ON r.id=s.cash_register_id AND r.company_id=s.company_id
JOIN sale_items i ON i.sale_id=s.id AND i.company_id=s.company_id
JOIN fiscal_documents f ON f.sale_id=s.id AND f.company_id=s.company_id AND f.total_cents=s.total_cents
JOIN fiscal_sequences seq ON seq.company_id=f.company_id AND seq.kind=f.kind
  AND seq.series=f.series AND seq.environment=f.environment
ORDER BY c.name;
SELECT company_id, sale_id, method, amount_cents FROM sale_payments ORDER BY company_id, method;
SELECT c.name, p.id, p.company_id, p.name, p.sku, p.price_cents, p.stock_qty
FROM products p JOIN companies c ON c.id=p.company_id ORDER BY c.name;
SQL
}
check_destination() {
  local current
  current=$(snapshot destino)
  if [[ "$current" != "$1" ]]; then
    echo "Erro: divergência no destino após $2." >&2
    exit 1
  fi
}

before=$(snapshot origem)
[[ "$before" == *'Padaria A|'*'|1690|1.250'* && "$before" == *'Padaria B|'*'|1750|9.875' ]]
[[ "$before" == *'|1690|1690|autorizado|t|'*'110111'*'nfceJsonV1'*'|1|1'* ]]
[[ "$before" == *'|1750|1750|autorizado|f||'*'nfceJsonV1'*'|1|3'* ]]
[[ "$before" == *'|pix|1600'* && "$before" == *'|pix|1660'* ]]
db pg_dump -U erp -d origem -Fc -f /tmp/erp.dump
restore() {
  db pg_restore -U erp -d destino --single-transaction --exit-on-error --clean --if-exists "$1"
}
restore /tmp/erp.dump
check_destination "$before" "a primeira restauração"
# Repetir em destino já populado precisa desfazer alterações sem duplicar registros.
sql destino <<'SQL'
UPDATE products SET stock_qty=0;
UPDATE fiscal_documents SET cancel_event=NULL, needs_check=false, payload=NULL;
UPDATE fiscal_sequences SET last_number=0;
DELETE FROM sale_payments;
SQL
altered=$(snapshot destino)
[[ "$altered" != "$before" ]]
restore /tmp/erp.dump
check_destination "$before" "repetir a restauração"
# Uma alteração posterior ao backup deve sobreviver à falha, inclusive na numeração.
sql destino <<< 'UPDATE fiscal_sequences SET last_number=last_number+10;'
recent=$(snapshot destino)
[[ "$recent" != "$before" ]]
# Interromper um arquivo depois do catálogo testa a reversão da limpeza inicial.
db sh -ec 'head -c "$(( $(wc -c < /tmp/erp.dump) * 9 / 10 ))" /tmp/erp.dump > /tmp/incompleto.dump'
if failure=$(restore /tmp/incompleto.dump 2>&1); then
  echo "Erro: a restauração aceitou um arquivo truncado." >&2
  exit 1
fi
check_destination "$recent" "a falha com arquivo truncado"
[[ "$failure" == *"pg_restore: error:"* ]] || { echo "$failure" >&2; exit 1; }
echo "Restauração, repetição e rejeição de arquivo truncado OK: tabelas, restrições, empresas, estoque, vendas, pagamentos, notas e numeração fiscal."

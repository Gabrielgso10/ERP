#!/usr/bin/env bash
# Ensaio completo do backup, sem rede e com dados fictícios. Roda dentro da imagem de backup:
#   docker build -t erp-backup deploy/backup
#   docker run --rm --network none --user postgres -v "$PWD":/repo:ro erp-backup bash /repo/scripts/testar-backup.sh
# Sobe um PostgreSQL descartável, usa uma pasta como "lado de fora" e confere: cópia, cifra, envio,
# aviso de falha, restauração e as recusas que protegem os dados.
set -euo pipefail
repo=$(cd "$(dirname "$0")/.." && pwd)
t=$(mktemp -d)
trap 'pg_ctl -D "$t/pg" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$t"' EXIT
mkdir "$t"/{bin,backups,fiscal,fora,novo-fiscal}

initdb -D "$t/pg" -U erp -A trust >/dev/null
pg_ctl -D "$t/pg" -o "-c listen_addresses='' -k $t -c fsync=off" -w start >/dev/null
export PGHOST=$t PGUSER=erp PGDATABASE=erp
createdb erp
sql() { psql -X -qAt -v ON_ERROR_STOP=1 -d "${1:-erp}"; }

# Troca o wget por um que só anota o aviso (sem rede no ensaio).
cat > "$t/bin/wget" <<'SH'
#!/bin/sh
echo "$*" >> "$AVISOS"
SH
chmod +x "$t/bin/wget"
export PATH="$t/bin:$PATH" AVISOS="$t/avisos"

age-keygen -o "$t/chave" 2>/dev/null
age-keygen -o "$t/outra" 2>/dev/null
export BACKUP_DIR=$t/backups FISCAL_DIR=$t/fiscal BACKUP_DESTINO=$t/fora
export BACKUP_CHAVE_PUBLICA=$(age-keygen -y "$t/chave") BACKUP_AVISO_URL=https://aviso.invalid/abc

n=0
ok() { n=$((n + 1)); echo "ok $n - $1"; }
falha() { echo "FALHOU: $1" >&2; [ -f "$t/saida" ] && sed 's/^/  | /' "$t/saida" >&2; exit 1; }
passa() { "$@" > "$t/saida" 2>&1 || falha "deveria funcionar: $*"; }
recusa() { if "$@" > "$t/saida" 2>&1; then falha "deveria recusar: $*"; fi; }
diz() { grep -qF -- "$1" "$t/saida" || falha "faltou a mensagem: $1"; }
fora() { find "$t/fora" -name 'erp-*.tar.age' | wc -l; }
locais() { find "$t/backups" -name 'erp-*.tar' | wc -l; }
bancos() { sql postgres <<< "select string_agg(datname, ' ' order by datname) from pg_database where not datistemplate"; }
retrato() {
  sql "$1" <<'SQL'
select c.name, s.number, s.total_cents, s.created_at, p.stock_qty from sales s
join companies c on c.id = s.company_id join products p on p.company_id = c.id order by 1, 2;
select count(*) from pg_constraint;
SQL
}
limpar_avisos() { : > "$t/avisos"; }

### Base vazia
for f in "$repo"/drizzle/[0-9]*.sql; do sql < "$f"; done
limpar_avisos
recusa erp-backup agora; diz "nenhuma empresa"
[ "$(fora)" = 0 ] && [ "$(locais)" = 0 ] || falha "base vazia gerou cópia"
grep -q '/fail' "$t/avisos" || falha "base vazia não avisou"
ok "base sem empresas não gera cópia e avisa (não encobre as cópias boas)"

sql <<'SQL'
insert into companies (name) values ('Padaria Secreta'), ('Barbearia B');
insert into products (company_id, name, sku, price_cents, stock_qty)
  select id, 'Pão', 'PAO', 1690, 9.875 from companies;
insert into cash_registers (company_id) select id from companies;
insert into sales (company_id, number, cash_register_id, subtotal_cents, total_cents)
  select r.company_id, 1, r.id, 1690, 1690 from cash_registers r;
SQL
mkdir -p "$t/fiscal/empresa-a/autorizados"
echo '<nfe>Padaria Secreta</nfe>' > "$t/fiscal/empresa-a/autorizados/1.xml"
original=$(retrato erp)

### Falhas não deixam rastro de sucesso
touch -d "@$(($(date +%s) - 20 * 86400))" "$t/backups/erp-20200101-0300.dump"
limpar_avisos
recusa env BACKUP_DESTINO=/proc/nao-existe erp-backup agora
grep -q '/fail' "$t/avisos" || falha "falha no envio não avisou"
[ ! -e "$t/backups/.ultimo-ok" ] || falha "falha marcada como sucesso"
[ -e "$t/backups/erp-20200101-0300.dump" ] || falha "falha apagou a cópia antiga"
ok "envio com erro: avisa, não marca sucesso e não apaga cópias antigas"

sleep 1
recusa env BACKUP_DESTINO=/proc/nao-existe erp-backup agora
[ "$(locais)" = 1 ] || falha "tentativas repetidas acumulam cópias locais: $(locais)"
ok "destino fora do ar: repetir a tentativa não enche o disco"

limpar_avisos; antes=$(locais)
recusa env PGHOST=/nao-existe erp-backup agora
grep -q '/fail' "$t/avisos" || falha "banco fora do ar não avisou"
[ "$(locais)" = "$antes" ] || falha "banco fora do ar deixou arquivo com nome de cópia boa"
ok "banco fora do ar: avisa e não deixa arquivo parcial"

mkdir "$t/ruim"; real=$(command -v rclone)
printf '#!/bin/sh\nif [ "$1" = cat ]; then "%s" "$@" | head -c 100; else exec "%s" "$@"; fi\n' "$real" "$real" > "$t/ruim/rclone"
chmod +x "$t/ruim/rclone"
recusa env PATH="$t/ruim:$PATH" erp-backup agora; diz "não confere"
[ ! -e "$t/backups/.ultimo-ok" ] || falha "cópia externa estragada marcada como sucesso"
ok "cópia que chega diferente do outro lado é recusada"

recusa env BACKUP_CHAVE_PUBLICA="$(grep AGE-SECRET "$t/chave")" erp-backup agora; diz "chave SECRETA"
! grep -q 'AGE-SECRET' "$t/saida" "$t/avisos" || falha "a chave secreta apareceu na mensagem"
recusa env BACKUP_CHAVE_PUBLICA= erp-backup agora; diz "BACKUP_CHAVE_PUBLICA"
recusa env BACKUP_B2_KEY=x BACKUP_DESTINO= erp-backup agora; diz "BACKUP_B2_BUCKET"
ok "configuração errada é recusada, sem mostrar a chave"

### Caminho feliz
rm -f "$t"/fora/* "$t"/backups/erp-*.tar; limpar_avisos
passa erp-backup agora
[ "$(fora)" = 1 ] && [ "$(locais)" = 1 ] || falha "esperava uma cópia de cada lado"
[ ! -e "$t/backups/erp-20200101-0300.dump" ] || falha "cópia local de 20 dias não foi apagada"
grep -q 'aviso.invalid/abc$' "$t/avisos" && ! grep -q '/fail' "$t/avisos" || falha "sucesso não avisado"
! grep -q 'Secreta' "$t/avisos" "$t/saida" || falha "dado de cliente saiu no aviso"
[ "$(bancos)" = 'erp postgres' ] || falha "base de verificação ficou para trás: $(bancos)"
[ -z "$(find "$t/backups" -name '.tmp*')" ] || falha "sobrou arquivo temporário"
[ -z "$(find "$t/backups" -name 'erp-*' -perm /077)" ] || falha "cópia local legível por outros usuários"
arquivo=$(find "$t/fora" -name 'erp-*.tar.age')
! grep -aq -e 'Secreta' -e 'PGDMP' "$arquivo" || falha "a cópia externa está legível sem a chave"
ok "cópia feita, testada, cifrada, enviada e avisada"

### Restauração a partir da cópia externa
passa erp-restaurar listar; diz "$(basename "$arquivo")"
passa erp-restaurar ensaio < "$t/chave"; diz "2 empresas"
[ "$(bancos)" = 'erp postgres' ] || falha "base do ensaio ficou para trás"
[ "$(retrato erp)" = "$original" ] || falha "o ensaio mexeu na base em uso"
ok "ensaio restaura a cópia externa sem tocar na base em uso"

recusa erp-restaurar ensaio < "$t/outra"
recusa erp-restaurar ensaio < /dev/null
recusa erp-restaurar definitivo < "$t/chave"; diz "já tem dados"
[ "$(retrato erp)" = "$original" ] || falha "a recusa mexeu na base em uso"
ok "chave errada, sem chave e base em uso são recusadas"

cp "$arquivo" "$t/inteiro"
head -c "$(( $(wc -c < "$t/inteiro") * 9 / 10 ))" "$t/inteiro" > "$arquivo"
recusa erp-restaurar ensaio < "$t/chave"
cp "$t/inteiro" "$arquivo"
ok "cópia truncada é recusada"

passa erp-restaurar ensaio "$(basename "$(find "$t/backups" -name 'erp-*.tar')")"
ok "ensaio também aceita a cópia local, sem chave"

# "Servidor novo": base vazia e volume fiscal vazio.
createdb erp_novo
echo x > "$t/novo-fiscal/resto"
recusa env PGDATABASE=erp_novo FISCAL_DIR="$t/novo-fiscal" erp-restaurar definitivo < "$t/chave"; diz "não está vazia"
rm "$t/novo-fiscal/resto"
passa env PGDATABASE=erp_novo FISCAL_DIR="$t/novo-fiscal" erp-restaurar definitivo < "$t/chave"
[ "$(retrato erp_novo)" = "$original" ] || falha "a restauração definitiva ficou diferente"
cmp "$t/fiscal/empresa-a/autorizados/1.xml" "$t/novo-fiscal/empresa-a/autorizados/1.xml" || falha "XML fiscal não voltou"
ok "servidor novo recebe banco e arquivos fiscais iguais"

### Sem destino externo
limpar_avisos
passa env BACKUP_DESTINO= BACKUP_CHAVE_PUBLICA= erp-backup agora; diz "SEM CÓPIA FORA DO SERVIDOR"
grep -q '/fail' "$t/avisos" || falha "falta de cópia externa não avisou"
ok "sem destino externo: guarda local e avisa que falta o principal"

### Horário (3h da manhã; relógio simulado)
export TZ=America/Sao_Paulo
em() { date -d "$1" +%s; }
rm -f "$t/backups/.ultimo-ok"
passa erp-backup vencido "$(em '2026-12-28 14:00')"
em '2026-12-28 14:00' > "$t/backups/.ultimo-ok"
recusa erp-backup vencido "$(em '2026-12-28 23:00')"
recusa erp-backup vencido "$(em '2026-12-29 02:50')"
passa erp-backup vencido "$(em '2026-12-29 03:05')"
passa erp-backup vencido "$(em '2026-12-31 01:00')"
ok "roda na instalação, depois todo dia às 3h, e logo que possível se atrasou"

echo "Backup OK: $n verificações."

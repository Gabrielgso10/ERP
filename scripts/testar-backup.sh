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
chmod 640 "$t/fiscal/empresa-a/autorizados/1.xml"
original=$(retrato erp)
# Coisas de outra pessoa, com nomes parecidos com os nossos: têm de sobreviver a tudo.
for b in erp_verificacao erp_ensaio erp_tmp_alheia; do
  createdb $b; sql $b <<< "create table sentinela (n int); insert into sentinela values (7)"
done
mkdir "$t/backups/.tmp-alheia" "$t/backups/.erp-tmp-alheia"; echo 7 | tee "$t/backups/.tmp-alheia/x" > "$t/backups/.erp-tmp-alheia/x"
base_bancos=$(bancos)
sentinelas() {
  for b in erp_verificacao erp_ensaio erp_tmp_alheia; do [ "$(sql $b <<< 'select n from sentinela')" = 7 ] || falha "$1: mexeu na base alheia $b"; done
  [ "$(cat "$t/backups/.tmp-alheia/x" "$t/backups/.erp-tmp-alheia/x" | tr -d '\n')" = 77 ] || falha "$1: apagou pasta alheia"
  [ "$(bancos)" = "${2:-$base_bancos}" ] || falha "$1: sobrou base temporária: $(bancos)"
  [ "$(find "$t/backups" -name '.erp-tmp-*' | wc -l)" = 1 ] || falha "$1: sobrou pasta temporária"
}
# Troca o pg_restore por um que faz algo antes: $1 = comando, com $alvo = base de destino.
com_gancho() {
  mkdir -p "$t/gancho"
  printf '#!/bin/bash\nalvo=; for a; do [ "$ant" = -d ] && alvo=$a; ant=$a; done\n%s\nexec %s "$@"\n' "$1" "$(command -v pg_restore)" > "$t/gancho/pg_restore"
  chmod +x "$t/gancho/pg_restore"
}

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

# Colisões forçadas: o sorteio e o relógio devolvem um nome que já é de outro.
mkdir "$t/colide"
alheia=erp_tmp_0000000000000000
printf '#!/bin/sh\necho 0000000000000000\n' > "$t/colide/od"; chmod +x "$t/colide/od"
createdb $alheia; sql $alheia <<< "create table sentinela (n int); insert into sentinela values (7)"
recusa env PATH="$t/colide:$PATH" erp-backup agora; diz "testar a restauração"
[ "$(sql $alheia <<< 'select n from sentinela')" = 7 ] || falha "a cópia apagou a base alheia de mesmo nome"
passa erp-backup agora
recusa env PATH="$t/colide:$PATH" erp-restaurar ensaio < "$t/chave"
[ "$(sql $alheia <<< 'select n from sentinela')" = 7 ] || falha "o ensaio apagou a base alheia de mesmo nome"
dropdb $alheia; rm "$t/colide/od"
real_date=$(command -v date)
printf '#!/bin/sh\ncase "$1" in +%%Y%%m%%d-*) echo 20300101-030000;; *) exec %s "$@";; esac\n' "$real_date" > "$t/colide/date"; chmod +x "$t/colide/date"
echo boa > "$t/backups/erp-20300101-030000.tar"; echo outra > "$t/backups/erp-20300101-020000.tar"
marca=$(cat "$t/backups/.ultimo-ok"); n_fora=$(fora)
recusa env PATH="$t/colide:$PATH" erp-backup agora; diz "já existe uma cópia"
[ "$(cat "$t/backups/erp-20300101-030000.tar")" = boa ] && [ "$(cat "$t/backups/erp-20300101-020000.tar")" = outra ] || falha "mexeu na cópia local anterior"
rm "$t/backups/erp-20300101-030000.tar"
echo boa > "$t/fora/erp-20300101-030000.tar.age"
recusa env PATH="$t/colide:$PATH" erp-backup agora; diz "enviar a cópia"
[ "$(cat "$t/fora/erp-20300101-030000.tar.age")" = boa ] || falha "sobrescreveu a cópia externa anterior"
[ ! -e "$t/backups/erp-20300101-030000.tar" ] && [ -e "$t/backups/erp-20300101-020000.tar" ] || falha "a limpeza deveria tirar só a cópia desta tentativa"
[ "$(cat "$t/backups/.ultimo-ok")" = "$marca" ] && [ "$(fora)" = "$((n_fora + 1))" ] || falha "a falha mudou a marca do último sucesso"
rm "$t/backups/erp-20300101-020000.tar" "$t/fora/erp-20300101-030000.tar.age" "$t/backups/.ultimo-ok"
sentinelas "colisão"
ok "nome repetido nunca apaga nem sobrescreve base ou cópia que já existia"

com_gancho 'exit 1'
recusa env PATH="$t/gancho:$PATH" erp-backup agora; diz "testar a restauração"
sentinelas "cópia com falha"
com_gancho 'touch "$PRONTO"; sleep 30'
export PRONTO=$t/pronto
env PATH="$t/gancho:$PATH" erp-backup agora > "$t/saida" 2>&1 & pid=$!
while [ ! -e "$PRONTO" ]; do sleep 0.1; done
kill -9 $pid; wait $pid 2>/dev/null || true; pkill -f 'sleep 30' || true
[ "$(bancos)" != "$base_bancos" ] || falha "a interrupção deveria ter deixado uma base para trás"
passa erp-backup agora
sentinelas "cópia depois de interrupção"
ok "bases e pastas de outros sobrevivem; as nossas são limpas mesmo depois de interrupção"

### Caminho feliz
rm -f "$t"/fora/* "$t"/backups/erp-*.tar; limpar_avisos
passa erp-backup agora
[ "$(fora)" = 1 ] && [ "$(locais)" = 1 ] || falha "esperava uma cópia de cada lado"
[ ! -e "$t/backups/erp-20200101-0300.dump" ] || falha "cópia local de 20 dias não foi apagada"
grep -q 'aviso.invalid/abc$' "$t/avisos" && ! grep -q '/fail' "$t/avisos" || falha "sucesso não avisado"
! grep -q 'Secreta' "$t/avisos" "$t/saida" || falha "dado de cliente saiu no aviso"
sentinelas "cópia"
[ -z "$(find "$t/backups" -name 'erp-*' -perm /077)" ] || falha "cópia local legível por outros usuários"
arquivo=$(find "$t/fora" -name 'erp-*.tar.age')
! grep -aq -e 'Secreta' -e 'PGDMP' "$arquivo" || falha "a cópia externa está legível sem a chave"
ok "cópia feita, testada, cifrada, enviada e avisada"

### Restauração a partir da cópia externa
passa erp-restaurar listar; diz "$(basename "$arquivo")"
passa erp-restaurar ensaio < "$t/chave"; diz "2 empresas"
sentinelas "ensaio"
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
novo() { env PGDATABASE=erp_novo FISCAL_DIR="$t/novo-fiscal" "$@" erp-restaurar definitivo < "$t/chave"; }
vazia() { [ "$(sql erp_novo <<< "select count(*) from pg_tables where schemaname = 'public'")" = 0 ] || falha "$1: o banco foi alterado"; }
xml=$t/novo-fiscal/empresa-a/autorizados/1.xml
com_novo=$(bancos)

echo x > "$t/novo-fiscal/resto"
recusa novo; diz "não é desta cópia"
vazia "arquivo alheio"; [ "$(cat "$t/novo-fiscal/resto")" = x ] || falha "arquivo alheio alterado"
rm "$t/novo-fiscal/resto"

# Arquivo que surge no meio da restauração, no mesmo caminho e em outro.
com_gancho "mkdir -p '$(dirname "$xml")'; echo concorrente > '$xml'"
recusa novo PATH="$t/gancho:$PATH"
vazia "mesmo caminho"; [ "$(cat "$xml")" = concorrente ] || falha "sobrescreveu o arquivo concorrente"
rm "$xml"
com_gancho "echo concorrente > '$t/novo-fiscal/outro'"
recusa novo PATH="$t/gancho:$PATH"; diz "não é desta cópia"
vazia "outro caminho"; [ "$(cat "$t/novo-fiscal/outro")" = concorrente ] || falha "apagou o arquivo concorrente"
rm "$t/novo-fiscal/outro"
ok "restauração definitiva preserva arquivo que já existia ou surgiu no meio, e não toca no banco"

# Interrompida com os XMLs já publicados e o banco por fazer: é só repetir.
com_gancho '[ "$alvo" != erp_novo ] || exit 1'
recusa novo PATH="$t/gancho:$PATH"
vazia "falha no banco"; [ -e "$xml" ] || falha "o XML deveria estar publicado antes do banco"
mkdir "$t/semtar"; printf '#!/bin/sh\ncase "$*" in *fiscal.tgz*) exit 1;; esac\nexec %s "$@"\n' "$(command -v tar)" > "$t/semtar/tar"; chmod +x "$t/semtar/tar"
recusa novo PATH="$t/semtar:$PATH"; vazia "falha na extração"
sentinelas "definitivo com falha" "$com_novo"
passa novo
[ "$(retrato erp_novo)" = "$original" ] || falha "a restauração definitiva ficou diferente"
diff -r "$t/fiscal" "$t/novo-fiscal" || falha "os arquivos fiscais não voltaram iguais"
[ "$(find "$t/novo-fiscal" -name 1.xml -perm 640)" = "$xml" ] || falha "a permissão do XML mudou"
sentinelas "definitivo" "$com_novo"
recusa novo; diz "já tem dados"
ok "servidor novo recebe tudo igual, também ao repetir depois de falha ou interrupção"

### Aviso que não sai
mkdir "$t/mudo"; printf '#!/bin/sh\nexit 1\n' > "$t/mudo/wget"; chmod +x "$t/mudo/wget"
rm -f "$t/backups/.ultimo-ok"; limpar_avisos; antes=$(fora)
sleep 1
passa env PATH="$t/mudo:$PATH" erp-backup agora; diz "enviada e conferida"; diz "AVISO NÃO ENVIADO"
[ -s "$t/backups/.ultimo-ok" ] && [ -s "$t/backups/.aviso-pendente" ] || falha "os dois estados não ficaram separados"
passa erp-backup reenviar-aviso
grep -q 'aviso.invalid/abc$' "$t/avisos" && [ ! -e "$t/backups/.aviso-pendente" ] || falha "o aviso pendente não foi reenviado"
[ "$(fora)" = "$((antes + 1))" ] || falha "reenviar o aviso refez a cópia"
ok "aviso que não sai fica pendente e é reenviado sem refazer a cópia"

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

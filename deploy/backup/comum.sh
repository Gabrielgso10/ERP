# Funções usadas por erp-backup e erp-restaurar.
umask 077
BACKUP_DIR=${BACKUP_DIR:-/backups}
FISCAL_DIR=${FISCAL_DIR:-/fiscal}

erro() { echo "ERRO: $*" >&2; exit 1; }
msg() { echo "$(date '+%d/%m/%Y %H:%M:%S') $*"; }
sql() { psql -X -qAt -v ON_ERROR_STOP=1 -d "$1"; }

# Bases e pastas temporárias têm nome único e uma marca nossa. Só o que tem a marca é apagado: algo de outra
# origem com nome parecido fica intacto. O que uma execução interrompida deixou sai na próxima (sob a trava).
MARCA_NOSSA="temporária do erp-backup"
criar_base() {
  local b
  b=erp_tmp_$(od -An -N8 -tx1 /dev/urandom | tr -d ' \n')
  # Se o nome já existir, o "create" falha e a execução para sem ter assumido a base.
  sql postgres <<< "create database $b template template0"
  sql postgres <<< "comment on database $b is '$MARCA_NOSSA'"
  base_tmp=$b
}
bases_nossas() {
  sql postgres <<< "select datname from pg_database where datname ~ '^erp_tmp_[0-9a-f]{16}\$' and shobj_description(oid, 'pg_database') = '$MARCA_NOSSA'"
}
apagar_base() {
  [ -n "${base_tmp:-}" ] || return 0
  if bases_nossas 2>/dev/null | grep -qx "$base_tmp"; then dropdb --if-exists --force "$base_tmp" 2>/dev/null || true; fi
  base_tmp=
}
criar_pasta() {
  local p
  p=$(mktemp -d "$1/.erp-tmp-XXXXXX")
  echo "$MARCA_NOSSA" > "$p/.marca"
  echo "$p"
}
limpar_pastas() {
  local p
  for p in "$1"/.erp-tmp-*; do
    if [ "$(cat "$p/.marca" 2>/dev/null)" = "$MARCA_NOSSA" ]; then rm -rf "$p"; fi
  done
}
limpar_bases() {
  local b
  for b in $(bases_nossas); do dropdb --if-exists --force "$b"; done
}

# Destino externo: um bucket do Backblaze B2 ou, em BACKUP_DESTINO, qualquer destino do rclone (ou uma pasta).
# O rclone lê a configuração destas variáveis; nada fica gravado em arquivo.
export RCLONE_CONFIG=/nao-usado RCLONE_LOG_LEVEL=ERROR
if [ -n "${BACKUP_B2_BUCKET:-}" ]; then
  [ -n "${BACKUP_B2_KEY_ID:-}" ] && [ -n "${BACKUP_B2_KEY:-}" ] || erro "preencha BACKUP_B2_KEY_ID e BACKUP_B2_KEY no .env"
  export RCLONE_CONFIG_EXTERNO_TYPE=b2 RCLONE_CONFIG_EXTERNO_ACCOUNT=$BACKUP_B2_KEY_ID RCLONE_CONFIG_EXTERNO_KEY=$BACKUP_B2_KEY
  BACKUP_DESTINO=externo:$BACKUP_B2_BUCKET
elif [ -n "${BACKUP_B2_KEY_ID:-}${BACKUP_B2_KEY:-}" ]; then
  erro "falta BACKUP_B2_BUCKET no .env"
fi
BACKUP_DESTINO=${BACKUP_DESTINO:-}

listar_externas() { rclone lsf --files-only --include 'erp-*.tar.age' "$BACKUP_DESTINO" | sort; }

# Quantas linhas há em cada tabela, uma por linha: "esquema.tabela|123".
contagens() {
  sql "$1" <<'SQL'
select format('%s.%s', schemaname, tablename) || '|' ||
  (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', schemaname, tablename), false, true, '')))[1]
from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by schemaname, tablename;
SQL
}

# Tudo ou nada: um erro no meio desfaz a restauração inteira.
restaurar_banco() { pg_restore --no-owner --no-acl --single-transaction --exit-on-error -d "$1" "$2"; }

# Uma cópia ou restauração por vez, também entre contêineres (a trava fica na pasta de backups).
travar() {
  exec 9> "$BACKUP_DIR/.trava"
  timeout "${1:-3600}" flock 9 || erro "outra cópia ou restauração está em andamento"
}

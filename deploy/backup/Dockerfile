# Serviço de backup: pg_dump/pg_restore da mesma versão do banco, age (cifra) e rclone (envio para fora).
# A age é compilada da fonte com a versão fixa e conferida pelo registro público de módulos do Go.
FROM golang:1-alpine AS age
RUN CGO_ENABLED=0 go install filippo.io/age/cmd/age@v1.3.2 filippo.io/age/cmd/age-keygen@v1.3.2

FROM postgres:16-alpine
COPY --from=age /go/bin/age /go/bin/age-keygen /usr/local/bin/
COPY --from=rclone/rclone:1.76 /usr/local/bin/rclone /usr/local/bin/rclone
COPY comum.sh /usr/local/lib/erp-backup/comum.sh
COPY erp-backup erp-restaurar /usr/local/bin/
RUN chmod 755 /usr/local/bin/erp-backup /usr/local/bin/erp-restaurar
ENTRYPOINT []
# A imagem do Postgres para com SIGINT, que o bash só atende depois do sleep.
STOPSIGNAL SIGTERM
CMD ["erp-backup", "servico"]

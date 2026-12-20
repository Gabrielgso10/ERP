# Operação em produção

Guia rápido para quem cuida do servidor. A instalação do zero está em `docs/hospedagem-gratuita.md`.

## Variáveis de ambiente (`.env` no servidor)

| Variável | Para quê |
| --- | --- |
| `POSTGRES_PASSWORD` | Senha do banco |
| `AUTH_SECRET` | Assina os cookies de login. Trocar desconecta todo mundo (não perde dados). |
| `FISCAL_SECRET` | Cifra certificados A1 e CSC. **Não troque** depois de os clientes enviarem certificados. |
| `DOMINIO` | Domínio do HTTPS (Caddy + Let's Encrypt) |

Guarde as três chaves num gerenciador de senhas. Sem o `FISCAL_SECRET`, um backup restaurado não abre os certificados
(cada cliente teria que enviar de novo).

## Atualizar

```bash
cd ERP && git pull
docker compose -f docker-compose.prod.yml up -d --build
```

As migrações rodam sozinhas antes do app subir. O app só recebe tráfego depois do healthcheck (`/api/health`) responder.

## Monitorar

- `https://SEU_DOMINIO/api/health` responde `{"ok":true}` quando app e banco estão bem. Cadastre num monitor grátis
  (ex.: UptimeRobot) para receber alerta por e-mail.
- Logs: `docker compose -f docker-compose.prod.yml logs -f app`.
- Logs e XMLs de retorno do emissor fiscal ficam no volume `fiscal-data` (`/app/data/fiscal`).

## Backup e restauração

O serviço `backup` grava um `pg_dump` por dia em `./backups` (guarda 14 dias). Copie a pasta para fora do servidor.

```bash
# restaurar um backup
docker compose -f docker-compose.prod.yml exec -T db pg_restore -U erp -d erp --clean --if-exists < backups/erp-AAAAMMDD-HHMM.dump
```

Teste a restauração de vez em quando num servidor de teste: backup que nunca foi restaurado não é backup.

## Segurança já ligada

- Senhas com bcrypt; mínimo 8 caracteres com letras e números.
- Bloqueio de login após 5 erros no mesmo e-mail (ou 30 no mesmo IP) em 15 minutos.
- Sessão revogável: trocar senha, mudar papel ou desativar alguém derruba as sessões dessa pessoa na hora.
- Cada consulta filtra pela empresa da sessão (multiempresa); a empresa nunca vem do formulário.
- Cabeçalhos HTTP: CSP, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- Certificado A1, senha e CSC cifrados com AES-256-GCM.

## Testar localmente sem HTTPS

Em produção o cookie de login é `Secure` (só HTTPS). Para testar a imagem em `http://localhost`, suba o app com
`INSECURE_COOKIES=1`. Nunca use isso no servidor.

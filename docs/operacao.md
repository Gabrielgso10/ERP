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

## Atualizar (checklist de release)

Cada atualização é feita a partir de um commit identificado (SHA) cuja CI passou. Registre o SHA, a data e quem
executou.

1. **Antes:** confira se a CI do SHA está verde (lint, tipos, testes, testes de banco, e2e e imagem Docker).
2. **Backup imediato**, além do diário:
   ```bash
   docker compose -f docker-compose.prod.yml exec -T db pg_dump -U erp -d erp -Fc > backups/antes-SHA.dump
   docker run --rm -v erp_fiscal-data:/d -v "$PWD/backups":/b alpine tar czf /b/fiscal-antes-SHA.tgz -C /d .
   ```
   Confirme que as três chaves do `.env` (`POSTGRES_PASSWORD`, `AUTH_SECRET`, `FISCAL_SECRET`) estão no gerenciador
   de senhas. O nome do volume pode variar com o nome da pasta (`docker volume ls`).
3. **Notas pendentes:** em **Notas fiscais**, não atualize com nota "a conferir", envio em andamento ou cancelamento
   aguardando resposta. Resolva ou espere antes.
4. **Atualizar:**
   ```bash
   cd ERP && git fetch && git checkout SHA
   docker compose -f docker-compose.prod.yml up -d --build
   ```
   As migrações rodam sozinhas antes do app subir; o app só recebe tráfego depois do healthcheck (`/api/health`).
5. **Smoke test** (2 minutos): `/api/health` responde `{"ok":true}`; entrar como dono; abrir Painel, PDV, Vendas,
   Notas fiscais e Caixa; fazer uma venda de teste numa empresa de demonstração em **Simulação** e cancelá-la.
6. **Reversão:** volte o código para o SHA anterior e rode o mesmo `up -d --build`. As migrações 0012–0016 só
   acrescentam colunas (`needs_check`, `sending_until`, `cancel_event`, `check_log`, comissão da venda, movimento de caixa desfeito), então o
   código anterior continua abrindo o banco. **Não** volte para uma versão anterior à 0012 se houver nota "a conferir"
   ou cancelamento pendente: essa versão ignora essas marcas e pode emitir outro número para a mesma venda.
   Restaurar o backup da etapa 2 só em último caso, numa base nova (veja "Recuperação"), porque apaga as vendas
   feitas depois dele.

Migrações atuais: `drizzle/0000` a `drizzle/0016` (0016: desfazer sangria/suprimento, aditiva). Ao acrescentar uma, atualize esta lista e diga se é só aditiva.

## Monitorar

- `https://SEU_DOMINIO/api/health` responde `{"ok":true}` quando app e banco estão bem. Cadastre num monitor grátis
  (ex.: UptimeRobot) para receber alerta por e-mail.
- Logs: `docker compose -f docker-compose.prod.yml logs -f app`.
- Logs e XMLs de retorno do emissor fiscal ficam no volume `fiscal-data` (`/app/data/fiscal`).

## Backup e restauração

O serviço `backup` grava um `pg_dump` por dia em `./backups` (guarda 14 dias). Copie a pasta para fora do servidor.

### Ensaio local com dados fictícios

Com Bash e Docker, execute na raiz do repositório:

```bash
./scripts/testar-restauracao.sh
```

O script inicia um PostgreSQL 16 descartável sem rede externa, portas publicadas ou volumes
do projeto. Usa autenticação local de confiança apenas nesse contêiner isolado. Aplica os
arquivos SQL de `drizzle/`, cria duas empresas com o mesmo SKU e preços e saldos diferentes,
gera um arquivo no formato customizado e restaura em outra base. Compara as contagens de
tabelas e restrições e confere o vínculo da venda com empresa, caixa, produto e nota.
As empresas compartilham a série e o número da nota, mas têm valores e sequências
fiscais diferentes. A conferência inclui pagamentos divididos entre Pix e dinheiro,
o JSON de envio e uma tentativa de cancelamento pendente.

Somente na cópia descartável, o script altera saldos, remove pagamentos e modifica os
registros fiscais antes de repetir a restauração. Depois avança a numeração fiscal em dez
posições e tenta restaurar um arquivo truncado. A falha deve preservar essa numeração mais
recente e os demais dados. Essa alteração serve exclusivamente para testar a reversão da
transação. Não a execute em uma base operacional.
Exija a mensagem de sucesso e código de saída zero. O contêiner é removido ao sair.
O ensaio não acessa a pilha do Compose nem valida arquivos de backup existentes, o histórico
do migrador, certificados, chaves ou o volume fiscal.

### Recuperação de uma cópia autorizada

Use uma instância de teste isolada e uma base de destino vazia, com o papel `erp` e versão
compatível. Confirme o servidor e o destino antes de executar. Nunca aponte o ensaio para a
base em uso. O arquivo precisa ser de origem confiável.

```bash
pg_restore --list backups/erp-AAAAMMDD-HHMM.dump
pg_restore -h localhost -U erp -d erp_recuperacao --single-transaction --exit-on-error backups/erp-AAAAMMDD-HHMM.dump
```

Se houver erro, interrompa a recuperação e investigue o arquivo e os logs. Compare empresas,
últimas vendas, saldos de estoque e valores do caixa com o fechamento de referência. Registre
o horário do backup e o tempo de recuperação. Valide o acesso pelo aplicativo isolado antes
de planejar a troca. Preserve a base anterior até a conferência. Recupere separadamente
as chaves guardadas e o volume fiscal quando necessário.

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

## Precisão do custo médio

O custo médio unitário é arredondado em centavos. Três unidades a R$ 3,33 com R$ 0,01 de frete
podem somar R$ 9,99 pelo custo exibido. A conta a pagar preserva R$ 10,00. Para conciliar a
compra, confira o total recebido e os lançamentos financeiros em vez de multiplicar o custo médio.

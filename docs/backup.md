# Cópia de segurança

Todo dia, a partir das 3h, o serviço `backup`:

1. copia o banco e os arquivos fiscais (XMLs) num pacote só;
2. restaura o banco numa base descartável e confere tabela por tabela (cópia que não restaura não conta);
3. guarda o pacote em `./backups` por 14 dias;
4. cifra com a sua chave pública e envia para fora do servidor;
5. baixa de volta o que enviou e compara;
6. avisa que deu certo. Se algo falhar, avisa a etapa e tenta de novo cerca de uma hora depois, até conseguir.

O que fica protegido e o que não fica:

- **Cópias externas: cifradas.** O servidor só tem a chave **pública**, que fecha mas não abre. Quem invadir a conta do
  armazenamento não lê nada.
- **Cópias locais (`./backups`): sem cifra**, só com permissão restrita ao administrador do servidor. Quem tiver acesso total
  ao servidor lê essas cópias, como já lê o próprio banco. Elas existem para uma recuperação rápida; não as copie para outro
  lugar sem cifrar.

## Configurar (uma vez, sem custo)

### 1. Chave da cópia

No servidor, na pasta do ERP:

```bash
docker compose -f docker-compose.prod.yml build backup
docker compose -f docker-compose.prod.yml run --rm --no-deps backup erp-backup chave
```

- A linha `AGE-SECRET-KEY-...` vai para um **gerenciador de senhas**, junto com `FISCAL_SECRET`, `AUTH_SECRET` e
  `POSTGRES_PASSWORD`. **Sem essa chave ninguém abre as cópias externas**, nem nós. Não a grave no servidor.
- A linha `age1...` (pública) vai para `BACKUP_CHAVE_PUBLICA` no `.env`.

O `FISCAL_SECRET` não vai na cópia, de propósito: sem ele, o certificado A1 dos clientes continua fechado mesmo para
quem abrir o pacote. Por isso ele precisa estar guardado à parte.

### 2. Onde guardar: Backblaze B2

10 GB grátis, sem cartão no cadastro. Fica numa empresa diferente da Oracle: se a conta do servidor for encerrada, as
cópias continuam.

1. Crie a conta em https://www.backblaze.com/sign-up/cloud-storage-v2 e ligue a verificação em duas etapas.
2. **Buckets → Create a Bucket**: nome único (ex.: `erp-copias-` e alguns números), **Private**, **Object Lock** ligado.
3. Na configuração de Object Lock do bucket, defina a retenção padrão de **30 dias**, no modo *Compliance* se a tela
   perguntar. Durante 30 dias, nem quem tiver a senha apaga uma cópia.
4. **Lifecycle Settings → Use custom lifecycle rules**: `daysFromUploadingToHiding` = **35** e
   `daysFromHidingToDeleting` = **1**. As cópias velhas somem sozinhas.
5. **Application Keys → Add a New Application Key**: escolha **só esse bucket** e **Read and Write**. A chave aparece uma
   vez. Preencha no `.env`: `BACKUP_B2_BUCKET`, `BACKUP_B2_KEY_ID` (keyID) e `BACKUP_B2_KEY` (applicationKey).

Cabem cerca de 36 cópias de até 280 MB. O aviso diário mostra o total usado: perto de 10 GB, diminua a retenção.

### 3. Quem avisa: Healthchecks.io

O plano grátis (20 monitores) aceita uso por empresa. O aviso vem de fora, então funciona até se o servidor inteiro cair.

1. Crie a conta em https://healthchecks.io e um *check* com **Period** de 1 dia e **Grace** de 3 horas.
2. Copie o endereço (`https://hc-ping.com/...`) para `BACKUP_AVISO_URL` no `.env`.

Chega e-mail quando a cópia falha e também quando passa um dia (mais 3 horas) sem notícia. O aviso leva só a etapa, o nome do arquivo e o
espaço usado, nunca dados dos clientes.

A cópia e o aviso são coisas separadas. Se a cópia deu certo e só o aviso não saiu, o registro mostra "AVISO NÃO ENVIADO", a
cópia vale e o aviso é reenviado a cada 5 minutos. Se ele nunca sair, o Healthchecks reclama da falta de notícia: um e-mail
de atraso pode ser só isso. Para saber qual dos dois, veja
`docker compose -f docker-compose.prod.yml logs --tail 50 backup`.

### 4. Ligar e testar

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml exec backup erp-backup agora
docker compose -f docker-compose.prod.yml run --rm restaurar ensaio
```

O segundo comando deve terminar com "enviada e conferida"; o terceiro pede a chave secreta e termina com "Ensaio OK".

Sem os passos 1 e 2, o serviço guarda só em `./backups` e registra "SEM CÓPIA FORA DO SERVIDOR". Num servidor recém-criado,
ele falha com "nenhuma empresa cadastrada" até o primeiro cadastro: uma base vazia não pode virar a cópia mais recente.

## Ensaio mensal

Uma vez por mês, e antes do primeiro cliente:

```bash
docker compose -f docker-compose.prod.yml run --rm restaurar ensaio
```

Baixa a cópia externa mais recente, abre com a chave secreta, restaura numa base separada, confere e apaga. Não toca na
base em uso. Confira se a quantidade de empresas e a data da última venda fazem sentido e anote a data e o tempo gasto.
É também a prova de que a chave guardada é a certa. O serviço diário já testa a restauração do banco; só este ensaio testa a chave.

## O servidor se perdeu: restaurar em outro

1. Prepare o servidor novo pelo `docs/hospedagem-gratuita.md` até criar o `.env`, mas **não ligue o app**. Use as mesmas
   `FISCAL_SECRET` e `AUTH_SECRET` e os mesmos dados `BACKUP_*`. A senha do banco pode ser nova.
2. Veja as cópias e restaure (sem nome de arquivo, usa a mais recente):
   ```bash
   docker compose -f docker-compose.prod.yml build restaurar
   docker compose -f docker-compose.prod.yml run --rm restaurar listar
   docker compose -f docker-compose.prod.yml run --rm restaurar definitivo
   ```
3. Ligue tudo: `docker compose -f docker-compose.prod.yml up -d --build`. As migrações que faltarem rodam sozinhas.
4. Entre como administrador e confira a última venda, o caixa e o estoque. Aponte o domínio para o IP novo.
5. **Antes de emitir nota fiscal**, confira na SEFAZ o último número autorizado de cada empresa. O que foi emitido depois da
   última cópia não está no sistema, e a numeração pode repetir. Lance também as vendas feitas nesse intervalo.

**O que o `definitivo` garante.** Ele testa a cópia inteira antes de mexer no destino, publica os XMLs sem sobrescrever nada
e grava o banco por último, de uma vez só. Recusa se a base já tiver dados ou se houver, na pasta fiscal, um arquivo
diferente dos da cópia.

**Se ele parar no meio** (queda de energia, erro), rode o mesmo comando de novo, com o mesmo arquivo: o banco continua vazio
e os XMLs já publicados são aceitos por serem iguais. Se a mensagem apontar um arquivo que não é da cópia, mova-o para outro
lugar, sem apagar, e repita. Se disser que a base já tem dados, o banco já entrou: siga para o passo 3 e confira.

**Quanto se perde:** o que foi registrado depois da última cópia boa. Com tudo funcionando, até cerca de um dia; se as cópias
vinham falhando, mais. Por isso o aviso de falha precisa ser resolvido no mesmo dia.

Para voltar a uma cópia local, passe o nome: `restaurar ensaio erp-AAAAMMDD-HHMMSS.tar`. As cópias locais não pedem chave.

## Testes automáticos

```bash
docker build -t erp-backup deploy/backup
docker run --rm --network none --user postgres -v "$PWD":/repo:ro erp-backup bash /repo/scripts/testar-backup.sh
```

Roda na CI, com dados fictícios e sem rede: cópia, cifra, envio para uma pasta, aviso, restauração em base nova, repetição depois
de interrupção, preservação de bases e arquivos alheios, e as recusas (chave errada, arquivo truncado, base em uso, base
vazia, destino fora do ar). Não cobre a conta real do Backblaze
nem a do Healthchecks: isso se confere no passo 4.

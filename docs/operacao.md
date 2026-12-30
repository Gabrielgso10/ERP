# Operação em produção

Guia rápido para quem cuida do servidor. A instalação do zero está em `docs/hospedagem-gratuita.md`.

## Variáveis de ambiente (`.env` no servidor)

| Variável | Para quê |
| --- | --- |
| `POSTGRES_PASSWORD` | Senha do banco |
| `AUTH_SECRET` | Assina os cookies de login. Trocar desconecta todo mundo (não perde dados). |
| `FISCAL_SECRET` | Cifra certificados A1 e CSC. **Não troque** depois de os clientes enviarem certificados. |
| `BACKUP_*` | Cópia fora do servidor e aviso de falha (`docs/backup.md`) |
| `DOMINIO` | Domínio do HTTPS (Caddy + Let's Encrypt) |

Guarde as três chaves num gerenciador de senhas. Sem o `FISCAL_SECRET`, um backup restaurado não abre os certificados
(cada cliente teria que enviar de novo).

## Atualizar (checklist de release)

Cada atualização é feita a partir de um commit identificado (SHA) cuja CI passou. Registre o SHA, a data e quem
executou.

1. **Antes:** confira se a CI do SHA está verde (lint, tipos, testes, testes de banco, e2e e imagem Docker) e se o
   SHA traz migração nova em `drizzle/` (isso decide a reversão, etapa 7).
2. **Notas pendentes:** em **Notas fiscais**, não atualize com nota "a conferir", envio em andamento ou cancelamento
   aguardando resposta. Resolva ou espere antes. Avise a equipe e escolha um horário sem vendas.
3. **Pare as escritas** para o banco e o volume fiscal ficarem no mesmo ponto:
   ```bash
   docker compose -f docker-compose.prod.yml stop app
   ```
4. **Backup imediato**, além do diário (banco e arquivos fiscais, testado e enviado para fora do servidor):
   ```bash
   docker compose -f docker-compose.prod.yml exec backup erp-backup agora
   ```
   Só continue se terminar com "enviada e conferida". Confirme que as chaves do `.env` (`POSTGRES_PASSWORD`,
   `AUTH_SECRET`, `FISCAL_SECRET`) e a chave secreta das cópias estão no gerenciador de senhas. Na primeira atualização
   com dados reais, rode antes o ensaio de restauração (`docs/backup.md`).
   Se a instalação ainda usa o serviço de backup antigo (só `.dump`), esse comando não existe: antes de tudo, siga
   "Primeira troca para o backup novo", em "Backup e restauração".
5. **Atualizar:**
   ```bash
   cd ERP && git fetch && git checkout SHA
   docker compose -f docker-compose.prod.yml up -d --build
   ```
   As migrações rodam sozinhas antes do app subir; o app só recebe tráfego depois do healthcheck (`/api/health`).
6. **Smoke test** (2 minutos): `/api/health` responde `{"ok":true}`; entrar como administrador; abrir Painel, PDV, Vendas,
   Notas fiscais e Caixa; fazer uma venda de teste numa empresa de demonstração em **Simulação** e cancelá-la.
7. **Reversão.** Coluna nova não quebra o código antigo, mas o código antigo **ignora** o que ela guarda. Por isso:
   - Se o SHA novo **não** trouxe migração, volte para o SHA anterior e rode o mesmo `up -d --build`.
   - Se trouxe, prefira **corrigir para a frente** (novo SHA com a correção). Só volte se o SHA anterior for
     comprovadamente compatível com o que já foi gravado. Exemplos do que se perde ao voltar:
     antes da 0018, o código ignora os acessos por usuário e todo funcionário (caixa, estoquista) volta a ver o
     faturamento do dia: desative esses usuários antes de reverter; antes da 0016, sangria desfeita volta a contar no esperado da gaveta; antes da 0015, o relatório perde a
     comissão gravada na venda; antes da 0013, cancelamento fiscal pendente é ignorado; antes da 0012, nota
     "a conferir" é ignorada e pode sair outro número para a mesma venda.
   - **Nunca** restaure o backup por cima da base em uso. Restaure numa base nova (`restaurar ensaio`, em `docs/backup.md`), confira e só
     então planeje a troca, sabendo que apaga o que foi gravado depois do backup.

Migrações atuais: `drizzle/0000` a `drizzle/0021` (0021: funções da empresa, aditiva; 0020: índices, aditiva; 0019: código de recuperação e histórico de senha; 0016: desfazer sangria/suprimento, aditiva; 0017: tema de cores e logo da empresa, aditiva; 0018: acessos por usuário, aditiva). Ao acrescentar uma, atualize esta lista e diga se é só aditiva.

## Monitorar

- `https://SEU_DOMINIO/api/health` responde `{"ok":true}` quando app e banco estão bem. Cadastre num monitor grátis
  (ex.: UptimeRobot) para receber alerta por e-mail.
- Logs: `docker compose -f docker-compose.prod.yml logs -f app`.
- XMLs autorizados e de retorno do emissor fiscal ficam no volume `fiscal-data` (`/app/data/fiscal`).

## Backup e restauração

O serviço `backup` copia o banco e os arquivos fiscais todo dia, testa a restauração, guarda 14 dias em `./backups` e envia
uma cópia cifrada para fora do servidor, com aviso se falhar. Configuração, ensaio mensal e recuperação em servidor novo:
**`docs/backup.md`**.

### Primeira troca para o backup novo

Os arquivos `erp-*.dump` antigos continuam em `./backups` e saem sozinhos depois de 14 dias. Com o código novo já baixado,
troque só esse serviço, com o app ligado, e siga `docs/backup.md`:

```bash
docker compose -f docker-compose.prod.yml up -d --build --no-deps backup
```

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

### Recuperação manual de um arquivo `.dump`

Para cópias antigas (`.dump`). As novas usam `restaurar ensaio` e `restaurar definitivo` (`docs/backup.md`).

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

## Venda sem resposta no PDV (rede instável)

Se o PDV mostrar "Sem resposta do servidor", **não refaça a venda**: toque em "Conferir a venda anterior". O sistema diz se ela foi registrada (não registre de novo) ou se não chegou (aí sim, refaça). Enquanto ela não tiver resposta, a tela onde ela ficou pendente (ou uma tela aberta ou recarregada depois) não deixa começar outra venda. Uma aba que já estava aberta antes pode seguir vendendo normalmente; isso não apaga a pendência. O que não se deve fazer é refazer a mesma venda antes de conferir.

- A conferência é definitiva: se a venda não estava gravada, a tentativa é descartada e um pedido atrasado que chegue depois é recusado.
- Ao abrir ou recarregar, a conferência de uma tentativa muito recente (menos de 8 segundos) espera completar esse tempo, porque ela pode ser de outra aba ainda enviando; tentativas mais antigas são conferidas na hora. Numa rede muito lenta, uma venda ainda a caminho pode ser descartada; o PDV avisa e a venda é refeita uma vez só.
- Depois de recarregar, o carrinho da venda avulsa volta como estava (itens, quantidades, desconto e pagamentos, só naquela aba). Cliente e observação não ficam guardados no navegador e precisam ser escolhidos de novo; o PDV avisa. Se o carrinho recuperado já tinha sido enviado, ele fica travado até a conferência: se a venda foi registrada, ele é descartado em vez de virar outra venda. Uma aba duplicada leva o mesmo carrinho com o mesmo código, então finalizar nas duas grava uma venda só.
- A conferência depois de recarregar usa o armazenamento do navegador só com o código de cada tentativa. O carrinho recuperado (item abaixo) fica guardado só naquela aba e some ao fechá-la. Em navegação anônima ou com armazenamento bloqueado, as duas coisas valem só enquanto a página estiver aberta.

## Certificado digital perto de vencer

O painel avisa o administrador quando faltam 30, 15 e 5 dias para o certificado A1 vencer, e a equipe que vende passa a ver o aviso nos últimos 5 dias e depois de vencido. Com o certificado vencido as notas param de sair: renove com a certificadora e envie o arquivo novo em Configurações, Nota fiscal.

## Administrador sem acesso

1. **Outro administrador** restaura a senha em Equipe.
2. **Código de recuperação**, gerado antes em Minha conta: na tela de entrada, "Esqueci minha senha". Vale uma vez e funciona
   mesmo com o login bloqueado.
3. **No servidor**, depois de confirmar quem está pedindo:
   `docker compose -f docker-compose.prod.yml run --rm migrate node scripts/restaurar-senha.mjs EMAIL`.
   Mostra uma senha provisória, que será trocada no próximo acesso.

Restaurar a senha (1 ou 3), mudar o papel ou desativar a pessoa cancela o código de recuperação dela. Trocar a própria
senha não cancela: se a troca foi por suspeita de invasão, gere também um código novo.

## Segurança já ligada

- Senhas com bcrypt; mínimo 8 caracteres com letras e números.
  Combinações óbvias (`senha123`, `padaria2026`) e senhas com nome, e-mail ou nome da empresa são recusadas ao criar,
  trocar ou restaurar. Senhas já em uso continuam valendo até a próxima troca. Não há troca obrigatória por prazo.
- Bloqueio de login em 15 minutos: 5 erros no mesmo e-mail a partir do mesmo endereço, 15 no mesmo e-mail somando
  todos os endereços, ou 30 no mesmo endereço. A troca de senha também limita os erros na senha atual (5).
- O bloqueio termina sozinho em até 15 minutos. Em **Equipe**, o administrador (ou quem tem esse acesso, menos para quem acessa mais do que ele)
  desbloqueia na hora ou restaura a senha; fica registrado quem fez e quando. O limite por endereço não é zerado.
- Aparelho em que a pessoa já entrou tem contagem própria (cookie assinado, 90 dias, cancelado quando a senha muda):
  errar a senha de propósito em outro lugar não tranca a pessoa no aparelho dela.
- Até 10 contas novas por hora do mesmo endereço (`SIGNUP_LIMIT_PER_HOUR` muda o limite, por exemplo num treinamento).
- Senha provisória só abre a tela de criar a senha: nenhuma outra tela, ação ou arquivo responde antes disso.
- Sessão revogável: trocar senha, deixar de ser administrador ou desativar alguém derruba as sessões dessa pessoa na hora.
- Cada consulta filtra pela empresa da sessão (multiempresa); a empresa nunca vem do formulário.
- Cabeçalhos HTTP: CSP com nonce por requisição (só rodam os scripts do próprio sistema), HSTS no Caddy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`.
- Certificado A1, senha e CSC cifrados com AES-256-GCM. O log em arquivo da biblioteca fiscal fica desligado.
- O servidor não sobe em produção com as chaves de exemplo do repositório.
- Arquivos criados pelo app (XMLs) e backups do banco só podem ser lidos pelo usuário que os criou.
- O contêiner do app roda sem privilégios de sistema.

### Ao atualizar uma instalação anterior a esta versão

- Se o `.env` ainda tiver `AUTH_SECRET` ou `FISCAL_SECRET` com o texto de exemplo, gere chaves novas
  (`openssl rand -base64 32`). Trocar `AUTH_SECRET` desconecta todos; trocar `FISCAL_SECRET` (ou `AUTH_SECRET`, se
  `FISCAL_SECRET` estiver vazio) exige enviar de novo o certificado e o CSC.
- Se já houve emissão em homologação ou produção, o app apaga sozinho os logs antigos do emissor fiscal
  (`logs/*.jsonl` no volume fiscal). Apague também as cópias antigas desse volume, ou guarde-as com o mesmo cuidado do
  certificado: elas trazem esses logs. Se alguma cópia saiu do seu controle, revogue o certificado A1 na certificadora.
- Os backups antigos em `./backups` continuam com a permissão anterior: `sudo chmod 600 backups/*`.

## Testar localmente sem HTTPS

Em produção o cookie de login é `Secure` (só HTTPS). Para testar a imagem em `http://localhost`, suba o app com
`INSECURE_COOKIES=1`. Nunca use isso no servidor.

## Precisão do custo médio

O custo médio unitário é arredondado em centavos. Três unidades a R$ 3,33 com R$ 0,01 de frete
podem somar R$ 9,99 pelo custo exibido. A conta a pagar preserva R$ 10,00. Para conciliar a
compra, confira o total recebido e os lançamentos financeiros em vez de multiplicar o custo médio.

## Estoque parado

A lista e o indicador no painel exigem o módulo **Produtos e estoque** (`produtos`) ativo e a permissão **Controlar o estoque** (`estoque`). Em **Estoque → Situação → Parado**, selecione **Filtrar**. O prazo inicial é de 90 dias por empresa. Quem também tem a permissão **Configurações da empresa** (`configuracoes`) pode abrir **Alterar prazo da empresa** e salvar o número de dias. A mudança vale para a lista e o painel.

Entram produtos ativos com saldo positivo, inclusive insumos. A contagem usa dias civis de Brasília e inclui o dia em que se atinge o prazo. Vale a última venda efetiva ou o consumo em produção, o que ocorreu por último. Crediário e venda com nota rejeitada continuam contando enquanto a venda for válida. Cancelamentos e estornos retiram o efeito do documento original. Perda, uso interno e reposição não reiniciam a contagem.

Quando nunca houve saída válida, vale a primeira entrada comprovada, inclusive recebimento parcial, produção, ajuste positivo ou contagem que aumentou o saldo. O filtro **Histórico insuficiente** separa saldos sem referência confiável. Confira as movimentações antes de tomar uma decisão. A permissão **Ver custos e margem** (`custos`) libera os valores, calculados pelo saldo atual e pelo custo médio.

**O prazo mede a inatividade do produto.** A idade das unidades em estoque pode ser diferente. Se a última venda zerou o estoque há 200 dias e uma compra repôs três unidades ontem, o produto aparece com 200 dias sem saída, mesmo após meses com saldo zero. Se o custo médio atual é R$ 12,50 por unidade, o valor exibido é R$ 37,50 pelas três unidades disponíveis hoje. Esse valor não representa capital imobilizado durante os 200 dias.

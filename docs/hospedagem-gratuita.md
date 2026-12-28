# Hospedagem gratuita (para começar a vender sem mensalidade de servidor)

Pesquisa de 18/12/2026. Planos gratuitos mudam: confira as páginas oficiais antes de assinar.

## Recomendação: um servidor grátis da Oracle Cloud com Docker

O ERP inteiro (app Next.js, Postgres, HTTPS e backup) roda num servidor só, com
`docker-compose.prod.yml`. O plano **Always Free** da Oracle Cloud dá, sem prazo para acabar,
até 4 núcleos ARM (Ampere A1), 24 GB de RAM e 200 GB de disco. É bem mais do que o ERP precisa
para dezenas de pequenos clientes.

| Opção | Custo | Por que sim / por que não |
| --- | --- | --- |
| **Oracle Cloud Always Free + Docker** (recomendado) | R$ 0 | Servidor de verdade, banco junto, sem limite de requisições e sem proibir uso comercial |
| Vercel Hobby | R$ 0 | **Não serve**: o plano grátis é só para uso pessoal, não comercial |
| Render (grátis) | R$ 0 | Dorme após 15 min sem uso e o Postgres grátis expira em 30 dias |
| Fly.io (grátis) | R$ 0* | Pede cartão; passou de US$ 5/mês, cobra o mês todo |
| Neon / Supabase (só banco) | R$ 0 | Bons para testar, mas ainda precisaria hospedar o app em outro lugar |
| Google Cloud e2-micro | R$ 0 | Só 1 GB de RAM: apertado para Next.js + Postgres |

Cuidados com a Oracle:
- Pede cartão de crédito no cadastro (só para verificar identidade; o Always Free não cobra).
- Em contas 100% gratuitas, a Oracle pode recolher VMs **ociosas** (CPU abaixo de 20% por 7 dias).
  Um ERP em uso normal não fica nesse nível o tempo todo, mas o backup diário fora do servidor é obrigatório.
  Converter a conta para "Pay As You Go" acaba com essa regra e os recursos Always Free continuam grátis.
- Às vezes aparece "Out of host capacity" ao criar a VM ARM: tente outro horário ou outra zona.

## Passo a passo

1. Crie a conta em cloud.oracle.com (escolha a região São Paulo ou Vinhedo; não dá para trocar depois).
2. Crie uma instância **VM.Standard.A1.Flex** com Ubuntu 24.04 (por exemplo 2 OCPUs e 12 GB; cabe no grátis).
3. Na lista de segurança da rede (VCN), libere as portas **80** e **443** de entrada.
   No Ubuntu da Oracle, libere também no firewall da VM:
   ```bash
   sudo iptables -I INPUT -p tcp -m multiport --dports 80,443 -j ACCEPT && sudo netfilter-persistent save
   ```
4. Instale o Docker: `curl -fsSL https://get.docker.com | sh`
5. Baixe o ERP e configure:
   ```bash
   git clone https://github.com/Gabrielgso10/ERP.git && cd ERP
   cp .env.producao.example .env   # preencha senha, AUTH_SECRET, FISCAL_SECRET e DOMINIO
   docker compose -f docker-compose.prod.yml up -d --build
   ```
6. Acesse `https://SEU_DOMINIO/cadastro`.

### Domínio sem pagar

- **sslip.io**: `129-146-10-20.sslip.io` aponta sozinho para o IP 129.146.10.20. HTTPS funciona.
- **DuckDNS**: subdomínio grátis como `minhaempresa.duckdns.org`.
- Para vender com marca própria, um `.com.br` custa cerca de R$ 40 por ano no Registro.br.
  É o único gasto que recomendamos assumir cedo, mas não é obrigatório.

### Atualizar e fazer backup

```bash
git pull && docker compose -f docker-compose.prod.yml up -d --build   # atualiza (migrações rodam sozinhas)
```

O serviço `backup` grava um `pg_dump` por dia em `./backups` e apaga os com mais de 14 dias.
Copie essa pasta para fora do servidor (o Object Storage da Oracle tem 20 GB grátis, ou um
Google Drive com `rclone`). Restaurar: `pg_restore -h localhost -U erp -d erp --clean arquivo.dump`.

Mais detalhes de operação (monitoramento, restauração, chaves) em `docs/operacao.md`.

## Quando vai deixar de ser grátis

- Muitos clientes ou exigência de alta disponibilidade (dois servidores, banco gerenciado).
- Certificados A1 dos clientes já ficam cifrados no banco (`FISCAL_SECRET`); guarde essa chave fora do servidor.
- Suporte: o plano grátis da Oracle não tem atendimento.

## Fontes

- Vercel Hobby (uso só pessoal): https://vercel.com/docs/plans/hobby
- Comparativo de planos grátis, set/2026: https://flaviocopes.com/hosting-free-tiers/
- Lista de computação grátis 2026 (Oracle, Google): https://amitpandeytiktok.github.io/awesome-free-compute-2026/compute.html

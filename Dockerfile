# Imagem de produção do ERP (Next.js standalone).
# Roda em qualquer servidor com Docker, inclusive ARM (Oracle Cloud Always Free).
# Debian (glibc) em vez de Alpine: a libxml nativa usada na assinatura das notas compila sem surpresas.

FROM node:22-bookworm-slim AS deps
WORKDIR /app
# Ferramentas para compilar módulos nativos (libxmljs2) quando não houver binário pronto para a arquitetura.
# Se o apt não estiver disponível, segue: o npm baixa o binário pronto (x64 e arm64).
RUN (apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*) || echo "apt indisponível: usando binários prontos"
COPY package.json package-lock.json ./
# --ignore-scripts: o xsd-schema-validator (dependência da lib fiscal) tenta compilar um helper Java
# na instalação, mas usamos a validação em JavaScript. Depois roda só os scripts que importam.
RUN npm ci --ignore-scripts && npm rebuild libxmljs2 esbuild

FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# Dependências de produção completas: as bibliotecas fiscais carregam arquivos e módulos em tempo
# de execução (XSDs, axios, binário da libxml) que o rastreio do Next não enxerga.
FROM deps AS prod-deps
RUN npm prune --omit=dev --ignore-scripts \
  # O compilador do Next (swc) e ferramentas de teste não são usados em produção.
  && rm -rf node_modules/@next/swc-* node_modules/typescript node_modules/playwright node_modules/playwright-core

# Etapa usada só para aplicar migrações (tem node_modules completo)
FROM build AS migrate
CMD ["node", "scripts/migrate.mjs"]

FROM node:22-bookworm-slim AS app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 \
  FISCAL_DATA_DIR=/app/data/fiscal TZ=America/Sao_Paulo
# openssl: a biblioteca fiscal chama o binário para abrir o certificado A1 (.pfx).
RUN apt-get update && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/* \
  && groupadd -r app && useradd -r -g app app \
  && mkdir -p /app/data/fiscal && chown -R app:app /app/data
COPY --from=prod-deps --chown=app:app /app/node_modules ./node_modules
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

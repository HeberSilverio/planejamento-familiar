# ---- Build: gera o servidor Nitro (.output) com as variáveis públicas do Supabase ----
FROM node:22-alpine AS builder
WORKDIR /app

# Dependências primeiro, para aproveitar o cache do Docker
COPY package.json package-lock.json ./
RUN npm ci --legacy-peer-deps

COPY . .

# Variáveis públicas (vão para o bundle do navegador). Nunca passe chave secreta aqui.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY

RUN npm run build

# ---- Runtime: só o servidor gerado, sem código-fonte nem devDependencies ----
FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

RUN addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /app/.output ./.output

USER app
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1

CMD ["node", ".output/server/index.mjs"]

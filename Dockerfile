# syntax=docker/dockerfile:1

FROM node:24-bookworm-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f AS base
ENV PNPM_HOME="/pnpm"
ENV COREPACK_HOME="/pnpm/corepack"
ENV PATH="$PNPM_HOME:$PATH"
WORKDIR /app

RUN corepack enable \
  && corepack prepare pnpm@11.9.0 --activate \
  && chmod -R a+rX /pnpm \
  && apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl gnupg openssl \
  && install -d /usr/share/postgresql-common/pgdg \
  && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
  && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client-17 \
  && rm -rf /var/lib/apt/lists/*

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json .nvmrc ./
COPY apps/admin/package.json ./apps/admin/package.json
COPY apps/portal/package.json ./apps/portal/package.json
COPY packages/auth/package.json ./packages/auth/package.json
COPY packages/config/package.json ./packages/config/package.json
COPY packages/db/package.json ./packages/db/package.json
COPY packages/dominio/package.json ./packages/dominio/package.json
COPY packages/migracion/package.json ./packages/migracion/package.json
COPY packages/operaciones/package.json ./packages/operaciones/package.json
COPY packages/quentli/package.json ./packages/quentli/package.json
COPY packages/ui/package.json ./packages/ui/package.json

RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY tsconfig.json ./
COPY apps ./apps
COPY packages ./packages
COPY scripts ./scripts
COPY deploy ./deploy
COPY docs ./docs
COPY .env.example ./
RUN NODE_ENV=production pnpm build \
  && mkdir -p /app/.storage /app/.backups \
  && chown -R node:node /app/.storage /app/.backups /app/apps/admin/.next /app/apps/portal/.next

FROM build AS migrator
ENV NODE_ENV=production
USER node
CMD ["sh", "-c", "pnpm --filter @ruiz/db exec drizzle-kit migrate && pnpm --filter @ruiz/operaciones init-admin"]

FROM build AS runner
ENV NODE_ENV=production
USER node
EXPOSE 3000 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const p=process.env.PORT||3001;fetch('http://127.0.0.1:'+p+'/api/salud').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["pnpm", "--filter", "@ruiz/portal", "exec", "next", "start", "--hostname", "0.0.0.0", "--port", "3001"]

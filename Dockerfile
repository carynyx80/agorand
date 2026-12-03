# API image for Railway. The web app is built by Vercel.
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && npm i -g pnpm@12.23.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY scripts scripts
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm install --frozen-lockfile --filter @agorand/api... && pnpm --filter @agorand/api build
ENV NODE_ENV=production
RUN mkdir -p apps/api/uploads && chown -R node:node /app/apps/api
USER node
WORKDIR /app/apps/api
EXPOSE 4000
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && exec node dist/index.js"]

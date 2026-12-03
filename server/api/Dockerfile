# Imagem da API do TI QUEST. Construir a partir da RAIZ do repositório (precisa de src/domain):
#   docker build -f server/api/Dockerfile -t tiquest-api .
FROM node:22-alpine AS build
WORKDIR /repo/server/api
COPY server/api/package.json server/api/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY src/domain /repo/src/domain
COPY server/api/ ./
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY server/api/package.json ./
COPY --from=build /repo/server/api/node_modules ./node_modules
COPY --from=build /repo/server/api/dist ./dist
COPY server/api/migrations ./migrations
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]

# OUMUA platform image (server + sandbox worker code). Build from the repository root:
#   docker build -f infrastructure/Dockerfile -t oumua-platform .
# NOT YET VERIFIED: Docker was not available in the environment where this file was written.
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json tsconfig.json *.md ./
RUN npm install --no-audit --no-fund typescript@5 @types/node@22
COPY scripts ./scripts
COPY src ./src
COPY platform ./platform
COPY tests ./tests
# the build also generates the docs and lessons under web/
COPY docs ./docs
COPY learn ./learn
COPY web ./web
RUN npm run build

FROM node:22-bookworm-slim
ENV NODE_ENV=production OUMUA_HOST=0.0.0.0 OUMUA_PORT=8787 OUMUA_DB_PATH=/data/oumua.db
WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/web ./web
COPY package.json ./
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8787
CMD ["node", "dist/platform/main.js"]

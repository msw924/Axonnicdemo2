FROM node:20-slim AS frontend
WORKDIR /app/app-ts/frontend
COPY app-ts/frontend/package*.json ./
RUN npm ci
COPY app-ts/frontend/ ./
RUN npm run build

FROM node:20-slim AS server
WORKDIR /app/app-ts
COPY app-ts/package*.json ./
RUN npm ci
COPY app-ts/tsconfig.json ./
COPY app-ts/src/ ./src/
COPY --from=frontend /app/app-ts/frontend/dist ./dist-ui/
RUN npx tsc

FROM node:20-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
COPY app-ts/package*.json ./app-ts/
WORKDIR /app/app-ts
RUN npm ci --omit=dev
COPY --from=server /app/app-ts/dist ./dist/
COPY --from=server /app/app-ts/dist-ui ./dist-ui/
WORKDIR /app
COPY config/ ./config/
# models/ and data/ come in via volume mounts at runtime — do not bake into image
EXPOSE 5000 45453
CMD ["node", "app-ts/dist/server.js"]

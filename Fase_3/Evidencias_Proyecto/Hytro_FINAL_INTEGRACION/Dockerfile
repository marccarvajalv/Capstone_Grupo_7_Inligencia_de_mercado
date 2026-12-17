FROM node:22-alpine
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/src ./src
COPY server/openapi.yaml ./openapi.yaml
RUN mkdir -p /data
ENV PORT=8787
ENV HYTRO_DATA_DIR=/data
ENV HYTRO_DB_PATH=/data/hytro.sqlite
# Overridden on Cloud Run by infra/gcloud/deploy.sh (firestore + firebase)
ENV HYTRO_PERSISTENCE=sqlite
ENV HYTRO_AUTH_PROVIDER=local
ENV NODE_ENV=production
EXPOSE 8787
CMD ["node", "src/index.js"]

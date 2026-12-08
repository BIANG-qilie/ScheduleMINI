# Sync relay only — for Railway / Fly / any container host
FROM node:20-alpine
WORKDIR /app
COPY sync-relay/server.mjs sync-relay/weekly-routes.mjs sync-relay/weekly-story-bundle.mjs ./
ENV PORT=8787
EXPOSE 8787
CMD ["node", "server.mjs"]

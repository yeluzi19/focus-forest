FROM node:24-bookworm-slim
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4180 DATA_FILE=/data/forest.sqlite
WORKDIR /app
COPY --chown=node:node package.json ./
COPY --chown=node:node worker ./worker
COPY --chown=node:node web ./web
COPY --chown=node:node drizzle ./drizzle
COPY --chown=node:node scripts/build.mjs ./scripts/build.mjs
COPY --chown=node:node server ./server
RUN node scripts/build.mjs && mkdir /data /backups && chown node:node /data /backups
USER node
EXPOSE 4180
CMD ["node", "server/index.mjs"]

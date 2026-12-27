# Quick-check image: Node only, no browser. Fits small/free plans (512 MB).
FROM node:22-slim
ENV NODE_ENV=production PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
USER node
ENV PORT=8080 WEBDOCTOR_ENGINE=static WEBDOCTOR_DATA=/tmp/webdoctor-jobs
EXPOSE 8080
CMD ["node", "src/server.ts"]

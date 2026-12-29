# WebDoctor server for Render's free web service (see render.yaml) or any
# Docker host. Node only, no browser: PDFs come from the pdfkit fallback.
# Fits the free plan's 512 MB RAM. It listens on $PORT (Render sets it,
# usually 10000) and falls back to 7860.
# Build: docker build -t webdoctor .   Run: docker run -p 7860:7860 webdoctor
# No secrets go in this image. The server needs no API key: the optional AI fix
# plan runs in the visitor's browser with the visitor's own Claude key.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
COPY schema ./schema
COPY site ./site
COPY fixtures ./fixtures
COPY scripts ./scripts
COPY tests/helpers ./tests/helpers
# The sample report for /app/ is made from the broken test fixture. If it
# cannot be made, /app/ still works without the sample.
RUN npm run build && (npm run site:sample || echo "Sample report skipped") && npm prune --omit=dev

FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/site ./site
COPY schema ./schema
# Run as the unprivileged node user (uid 1000), not root.
USER node
ENV WEBDOCTOR_DATA=/tmp/webdoctor-jobs WEBDOCTOR_SITE_DIR=/app/site
EXPOSE 7860
CMD ["sh", "-c", "PORT=${PORT:-7860} exec node dist/server.js"]

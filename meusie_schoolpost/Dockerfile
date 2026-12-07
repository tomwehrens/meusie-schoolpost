# Meusie Schoolpost: een browser (Chromium via Playwright) die ingelogd blijft bij Parro en Isy.
FROM node:20-bookworm-slim

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    NODE_ENV=production \
    TZ=Europe/Amsterdam

WORKDIR /app
COPY app/package.json /app/package.json
RUN npm install --omit=dev \
 && npx playwright install --with-deps chromium \
 && apt-get update && apt-get install -y --no-install-recommends tzdata fonts-noto-color-emoji \
 && rm -rf /root/.npm /var/lib/apt/lists/* /tmp/*

COPY app /app
CMD ["node", "/app/server.mjs"]

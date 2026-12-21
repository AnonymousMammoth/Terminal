FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive

# Install Chromium, tzdata, and crisp e-ink fonts (zero native npm builds needed)
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium \
    ca-certificates \
    tzdata \
    fonts-inter \
    fonts-jetbrains-mono \
    fonts-dejavu-core \
    fonts-liberation \
    && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    CHROME_PATH=/usr/bin/chromium \
    XDG_CONFIG_HOME=/tmp/xdg-config \
    XDG_CACHE_HOME=/tmp/xdg-cache \
    PUID=1000 \
    PGID=1000

WORKDIR /app

COPY package.json ./
COPY src ./src
COPY config.example.json ./
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh && \
    mkdir -p /app/data /tmp/kindle-trmnl /tmp/xdg-config /tmp/xdg-cache && \
    chown -R 1000:1000 /app /tmp/kindle-trmnl /tmp/xdg-config /tmp/xdg-cache

EXPOSE 8080

HEALTHCHECK --interval=60s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "const p=process.env.PORT||8080; fetch('http://127.0.0.1:'+p+'/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "src/server.js"]

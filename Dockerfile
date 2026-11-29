# EduTrack API — portable container image.
# Works unchanged on Railway, Render, Fly.io or any Docker host.
FROM node:22-slim

# Prisma's query engine needs OpenSSL; slim images do not ship it.
RUN apt-get update -y \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first so this layer is cached between code changes.
# prisma/ must be present because `npm ci` runs `prisma generate` (postinstall).
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
# The app listens on $PORT (hosts like Railway/Render set it); 3000 is the default.
EXPOSE 3000

RUN chown -R node:node /app
USER node

# Apply pending database migrations, then start the server.
# `exec` makes node PID 1 so it receives shutdown signals from the host.
CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/main"]

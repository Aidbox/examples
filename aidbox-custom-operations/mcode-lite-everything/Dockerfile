FROM oven/bun:1-alpine
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src ./src
USER bun
EXPOSE 3000
# Bun runs the TypeScript sources directly: no build step.
CMD ["bun", "src/server.ts"]

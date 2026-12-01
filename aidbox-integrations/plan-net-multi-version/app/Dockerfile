FROM oven/bun:1.4-alpine
WORKDIR /app
# No runtime dependencies: Bun runs the TypeScript directly.
COPY capability ./capability
COPY src ./src
USER bun
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --retries=20 \
  CMD wget -qO- http://localhost:3000/health || exit 1
CMD ["bun", "src/server.ts"]

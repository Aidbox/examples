FROM node:24-alpine
WORKDIR /app
# No runtime dependencies: Node 24 runs the TypeScript sources directly.
COPY package.json ./
COPY src ./src
USER node
EXPOSE 3000
CMD ["node", "src/server.ts"]

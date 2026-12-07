FROM node:24-alpine

WORKDIR /app
COPY src ./src
COPY openapi ./openapi

# No dependencies: Node runs the TypeScript sources directly.
CMD ["node", "--disable-warning=ExperimentalWarning", "src/main.ts"]

FROM node:22-alpine

WORKDIR /app

COPY package.json server.mjs server.json glama.json smithery.yaml LICENSE README.md ./
COPY src ./src

CMD ["node", "./server.mjs"]

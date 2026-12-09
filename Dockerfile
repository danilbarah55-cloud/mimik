FROM node:22-slim

RUN apt-get update && apt-get install -y --no-install-recommends curl unzip ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL https://bun.sh/install | bash

ENV BUN_INSTALL="/root/.bun"
ENV PATH="/root/.bun/bin:${PATH}"

WORKDIR /app

COPY package.json bun.lock* .npmrc ./
RUN npm install --legacy-peer-deps

COPY . .

RUN npm run build && node scripts/prebuild-exe.mjs

ENV NODE_ENV=production
EXPOSE 10000

CMD ["npm", "run", "start"]

FROM node:22-alpine AS deps

WORKDIR /app

RUN apk add --no-cache tzdata

COPY package.json package-lock.json* ./
RUN npm install

FROM node:22-alpine AS build

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY package.json tsconfig.json ./
COPY src ./src

RUN npm run build

FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV TZ=Europe/Moscow

COPY package.json ./
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY src ./src

CMD ["node", "dist/index.js"]

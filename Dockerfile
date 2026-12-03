# Multi-stage Dockerfile for AbstractiFy self-hosted deployment (Issue #11)
FROM node:22-alpine AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package*.json ./
COPY netlify.toml ./
COPY netlify ./netlify
COPY public ./public

EXPOSE 8888
CMD ["npx", "netlify", "dev", "--host", "0.0.0.0", "--port", "8888"]

# ---------------------------------------------------------------------------
# Kryptic Frontend - Angular 22
# Multi-stage build:
#   1. Builder: install deps and compile the Angular app (production).
#   2. Runtime: serve the static files with nginx and proxy API/socket.io
#     requests to the backend container.
# ---------------------------------------------------------------------------

# Build stage
FROM node:22-alpine AS builder
WORKDIR /app

# Angular's esbuild pipeline needs more than the default Node heap.
ENV NODE_OPTIONS=--max-old-space-size=4096

# Install dependencies first (better layer caching)
COPY package*.json ./
RUN npm ci --fetch-retries=5 --fetch-retry-mintimeout=2000 --fetch-retry-maxtimeout=120000 --fetch-timeout=600000

# Copy the application source and build for production
COPY . .
RUN npm run build

# Runtime stage
FROM nginx:alpine

# Remove default nginx static assets
RUN rm -rf /usr/share/nginx/html/*

# Copy the compiled Angular application from the builder stage
COPY --from=builder /app/dist/chat-frontend/browser /usr/share/nginx/html

# Custom nginx config: SPA fallback + /api and /socket.io proxy to backend
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 80

# Run nginx in the foreground so the container stays alive
CMD ["nginx", "-g", "daemon off;"]

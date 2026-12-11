FROM node:22-bookworm-slim AS frontend
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

FROM python:3.12-slim
WORKDIR /app
ENV APP_ENV=production HOST=0.0.0.0 PORT=10000 SIDEQUEST_DB=/var/data/sidequest.sqlite3
COPY server.py ./server.py
COPY --from=frontend /app/dist ./dist
EXPOSE 10000
CMD ["python3", "server.py"]

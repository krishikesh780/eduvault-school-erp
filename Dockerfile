# syntax=docker/dockerfile:1.7
# ---------- stage 1: build the React SPA ----------
FROM node:22-alpine AS web
WORKDIR /web
ENV NPM_CONFIG_AUDIT=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_PROGRESS=false
COPY frontend/package.json frontend/package-lock.json ./
# BuildKit cache mount: reuse the npm cache across builds (not baked in a layer).
RUN --mount=type=cache,target=/root/.npm \
    npm ci --no-audit --no-fund --prefer-offline
COPY frontend/ ./
RUN npm run build

# ---------- stage 2: API + SPA in one image ----------
FROM python:3.15-slim AS api
# uv is a static binary: copy it in instead of pip-installing it.
COPY --from=ghcr.io/astral-sh/uv:0.9.13 /uv /usr/local/bin/uv
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    UV_PYTHON_DOWNLOADS=never \
    PORT=8080
ARG GIT_SHA=dev
LABEL org.opencontainers.image.revision=$GIT_SHA \
      org.opencontainers.image.title="eduvault-api"

# `apt-get upgrade` pulls the pending Debian security updates too: without it the
# trivy image scan fails on fixable HIGHs in the untouched base layer (libssl3t64).
RUN apt-get update && apt-get install -y --no-install-recommends \
        libpq5 curl postgresql-client \
    && apt-get upgrade -y \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY backend/requirements.lock.txt ./
# uv resolves + installs the frozen lock ~5-10x faster than pip, and the cache
# mount keeps wheels between builds without bloating the final layer.
RUN --mount=type=cache,target=/root/.cache/uv \
    uv pip install --system --break-system-packages -r requirements.lock.txt

COPY backend/app ./app
COPY backend/run.py backend/alembic.ini ./
COPY backend/alembic ./alembic
# Operational scripts run as Cloud Run jobs against this same image (schema
# migrations, the pricing-catalogue sync, backups), so they ship with it.
COPY backend/scripts ./scripts
COPY --from=web /web/dist ./static

RUN useradd -m -u 10001 appuser \
    && mkdir -p /app/uploads \
    && chown -R appuser /app
USER appuser

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD curl -fsS http://127.0.0.1:8080/ready || exit 1

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --workers 1 --proxy-headers --forwarded-allow-ips=*"]

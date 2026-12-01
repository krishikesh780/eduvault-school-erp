# API-only image (no SPA bundle).
#
# The deployable production image is the repo-root `Dockerfile`, which builds the
# React app and copies it into this same image. Keep this file only for
# `gcloud run deploy --source backend/` style emergency runs.

FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=8080

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
        libpq5 curl postgresql-client \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.lock.txt ./
RUN pip install --no-cache-dir -r requirements.lock.txt

COPY app ./app
COPY run.py ./
COPY alembic.ini ./
COPY alembic ./alembic

RUN mkdir -p /app/uploads

EXPOSE 8080

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --workers 1 --proxy-headers --forwarded-allow-ips=*"]

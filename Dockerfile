# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS frontend
WORKDIR /build/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
COPY demo/ /build/demo/
RUN npm run build

FROM python:3.12-slim-bookworm AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HOME=/home/peel
WORKDIR /app
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 10001 peel
COPY server/requirements.txt ./server/requirements.txt
RUN pip install --no-cache-dir -r server/requirements.txt
COPY --chown=peel:peel server/ ./server/
COPY --from=frontend --chown=peel:peel /build/web/dist/ ./web/dist/
COPY --chown=peel:peel web/public/walls/ ./web/public/walls/
RUN mkdir -p /app/data && chown peel:peel /app/data
# Download OCR weights during the build, while network access is expected.
RUN PYTHONPATH=server python -c "import vision; vision.engine()"
USER peel
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8080/api/brain', timeout=4)" || exit 1
CMD ["python", "-m", "uvicorn", "main:app", "--app-dir", "server", "--host", "0.0.0.0", "--port", "8080"]

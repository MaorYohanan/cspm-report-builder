# syntax=docker/dockerfile:1
# Base images are pinned by digest (multi-arch index digests, so amd64 and arm64 both resolve). Refresh them with
#   docker buildx imagetools inspect python:3.11-slim     (and node:22-slim)
# Dependabot (docker ecosystem) opens a PR when a newer digest of the same tag exists.
#
# Build args
#   INCLUDE_CORP_CA=1 (default)  trust the corporate TLS-inspection CA(s) from ./certs/*.crt, in every stage (local builds
#                                behind Netskope-style proxies). Use --build-arg INCLUDE_CORP_CA=0 for CI / production:
#                                ./certs is then NOT copied into the final image at all.
ARG INCLUDE_CORP_CA=1

# Corp CA selector: corp-ca-1 carries ./certs, corp-ca-0 is empty; "corp-ca" resolves to one of them via the build arg.
FROM scratch AS corp-ca-1
COPY certs/ /
FROM scratch AS corp-ca-0
FROM corp-ca-${INCLUDE_CORP_CA} AS corp-ca

# Stage 0: build the new React UI (frontend/) into static files served by Flask at /app/
FROM node:22-slim@sha256:bb1bfa8eeb0ecbb463fc52f1b689d147b73f53cc57ab6cf0d22eb27504e27070 AS frontend-builder

WORKDIR /frontend

# Corporate TLS-inspection CA (e.g. Netskope): same ./certs handling as the Python stages (no .crt = no-op).
# node:22-slim ships without the ca-certificates package (so no update-ca-certificates); install it first.
RUN apt-get update && \
    apt-get install -y --no-install-recommends ca-certificates && \
    rm -rf /var/lib/apt/lists/*
COPY --from=corp-ca / /usr/local/share/ca-certificates/corp/
RUN update-ca-certificates
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

# Dependencies first (cached until package*.json changes), then the sources
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# The new UI imports the legacy pure modules unchanged through the `@legacy` alias (../static/js/src from /frontend)
COPY static/js/src/ /static/js/src/
RUN npm run build

# Stage 1: Python dependencies builder
FROM python:3.11-slim@sha256:7032841967d07aa3353905945dc186901c89b6b319c61425f4439f677a4a8a34 AS python-builder

WORKDIR /app

# Install system dependencies needed for building Python packages
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        gcc \
        libc-dev \
    && rm -rf /var/lib/apt/lists/*

# Corporate TLS-inspection CA (e.g. Netskope): put the root/intermediate .crt files in ./certs
# (git-ignored) and they are trusted by apt, pip, Node (Playwright download) and Python requests.
# With no .crt in ./certs, or --build-arg INCLUDE_CORP_CA=0, this is a no-op (CI / production builds).
COPY --from=corp-ca / /usr/local/share/ca-certificates/corp/
RUN update-ca-certificates
ENV PIP_CERT=/etc/ssl/certs/ca-certificates.crt \
    SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
    REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt \
    NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

# Python dependencies. requirements.lock (hash-pinned, transitive deps included; generated for Python 3.11 / linux) is
# installed with --require-hashes when present; otherwise fall back to the exact pins in requirements.txt.
# The glob keeps COPY from failing if the lock file is ever absent.
COPY requirements.tx[t] requirements.loc[k] ./
RUN if [ -f requirements.lock ]; then \
        pip install --no-cache-dir --user --require-hashes --no-deps -r requirements.lock; \
    else \
        pip install --no-cache-dir --user -r requirements.txt; \
    fi

# Stage 2: Final runtime image
FROM python:3.11-slim@sha256:7032841967d07aa3353905945dc186901c89b6b319c61425f4439f677a4a8a34

# Labels for metadata
LABEL maintainer="CSPM Report Builder Team" \
      version="1.0.0" \
      description="A self-hosted tool for building cloud security reports with Wiz integration and Hebrew PDF export"

WORKDIR /app

# Corporate TLS-inspection CA (e.g. Netskope): put the root/intermediate .crt files in ./certs
# (git-ignored) and they are trusted by apt, pip, Node (Playwright download) and Python requests.
# With no .crt in ./certs, or --build-arg INCLUDE_CORP_CA=0, this is a no-op (CI / production builds).
COPY --from=corp-ca / /usr/local/share/ca-certificates/corp/
RUN update-ca-certificates
ENV PIP_CERT=/etc/ssl/certs/ca-certificates.crt \
    SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt \
    REQUESTS_CA_BUNDLE=/etc/ssl/certs/ca-certificates.crt \
    NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt

# Install only runtime system dependencies for Playwright Chromium + Hebrew fonts.
# libatk/libcups/libasound were renamed with a "t64" suffix in Debian 13 (Trixie)
# as part of the 64-bit time_t ABI transition; the older non-t64 names are gone
# on Trixie/Noble. We try the t64 names first and fall back to non-t64 so the
# image builds on both Debian 12 (the current python:3.11-slim) and Debian 13+.
# apt-get upgrade picks up Debian security fixes published after the pinned base-image digest was built.
RUN set -eu; \
    apt-get update; \
    apt-get upgrade -y --no-install-recommends; \
    apt-get install -y --no-install-recommends \
        libnss3 libdrm2 libxkbcommon0 libxcomposite1 libxdamage1 \
        libxrandr2 libgbm1 libpango-1.0-0 libcairo2 \
        libxshmfence1 libxfixes3 libx11-xcb1 \
        fonts-noto fonts-noto-cjk fonts-unifont; \
    apt-get install -y --no-install-recommends \
        libatk1.0-0t64 libatk-bridge2.0-0t64 libcups2t64 libasound2t64 \
    || apt-get install -y --no-install-recommends \
        libatk1.0-0 libatk-bridge2.0-0 libcups2 libasound2; \
    rm -rf /var/lib/apt/lists/*

# setuptools/wheel ship with the base image but nothing at runtime uses them (and their vendored libs carry HIGH CVEs).
RUN pip uninstall -y setuptools wheel

# Create non-root user for security BEFORE copying dependencies
RUN useradd -m -u 1000 -s /bin/bash appuser && \
    mkdir -p output uploads/states instance && \
    chown -R appuser:appuser /app

# Copy Python dependencies from builder stage to appuser's home
COPY --from=python-builder --chown=appuser:appuser /root/.local /home/appuser/.local

# Make pip packages available for appuser
ENV PATH=/home/appuser/.local/bin:$PATH

# Switch to non-root user BEFORE installing Playwright
USER appuser

# Install Playwright Chromium browser as appuser
RUN playwright install chromium

# Application source, only what runs (no tests, docs, frontend sources or helper scripts). Do this last for layer caching.
COPY --chown=appuser:appuser app.py gunicorn.conf.py alembic.ini ./
COPY --chown=appuser:appuser backend/ backend/
COPY --chown=appuser:appuser migrations/ migrations/
COPY --chown=appuser:appuser templates/ templates/
COPY --chown=appuser:appuser assets/ assets/
COPY --chown=appuser:appuser static/ static/
# First-admin helper (python scripts/set_password.py, see PRODUCTION_DEPLOY.md)
COPY --chown=appuser:appuser scripts/set_password.py scripts/set_password.py

# The built new UI (stage 0), served by Flask at /app/
COPY --from=frontend-builder --chown=appuser:appuser /frontend/dist /app/frontend/dist

EXPOSE 8080

# Liveness probe (stdlib only; follows $PORT). Compose / orchestrators may override it.
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD ["python", "-c", "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/api/health' % os.environ.get('PORT', '8080'), timeout=5)"]

# Use exec form of CMD for proper signal handling
CMD ["gunicorn", "--config", "gunicorn.conf.py", "app:app"]

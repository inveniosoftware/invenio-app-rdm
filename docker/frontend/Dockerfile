# syntax=docker/dockerfile:1.7
# SPDX-License-Identifier: MIT
#
# Frontend image: the InvenioRDM UI application (server-rendered Jinja pages,
# React apps, Semantic UI theme) with its web assets compiled at build time.
#
# Why Python is in the frontend image: InvenioRDM renders pages server-side in
# a Flask "UI app" (invenio_app.wsgi_ui) that calls the Python service layer.
# The JavaScript bundles are assembled by `invenio webpack` from every
# installed Invenio package, so the asset build also needs the Python package.
# Node.js is used only in the build stage and is absent from the runtime image.
#
# Build from the repository root:
#   docker build -f docker/frontend/Dockerfile -t invenio-rdm-frontend .
# Frontend tests:
#   docker build -f docker/frontend/Dockerfile --target test .

ARG UBUNTU_VERSION=24.04
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS node

# ---------------------------------------------------------------------------
FROM ubuntu:${UBUNTU_VERSION} AS python-base

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8 \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    VIRTUAL_ENV=/opt/venv \
    PATH=/opt/venv/bin:/opt/invenio/bin:$PATH \
    INVENIO_INSTANCE_PATH=/opt/invenio/var/instance

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      python3.12 python3.12-venv libcairo2 ca-certificates curl tini \
 && rm -rf /var/lib/apt/lists/* \
 && python3.12 -m venv "${VIRTUAL_ENV}" \
 && (userdel --remove ubuntu 2>/dev/null || true) \
 && groupadd --system --gid 1000 invenio \
 && useradd --system --uid 1000 --gid invenio --home-dir /opt/invenio --shell /usr/sbin/nologin invenio

# ---------------------------------------------------------------------------
FROM python-base AS builder

ARG PIP_INDEX_URL=https://pypi.org/simple
ARG PYTHON_EXTRAS=opensearch2,s3
ENV PIP_INDEX_URL=${PIP_INDEX_URL} \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /src
COPY pyproject.toml README.md LICENSE ./
COPY invenio_app_rdm ./invenio_app_rdm

RUN --mount=type=secret,id=extra_ca,required=false \
    --mount=type=cache,target=/root/.cache/pip \
    if [ -s /run/secrets/extra_ca ]; then export PIP_CERT=/run/secrets/extra_ca; fi \
 && pip install "babel>=2.12" \
 && pybabel compile --use-fuzzy -d invenio_app_rdm/translations \
 && pip install ".[${PYTHON_EXTRAS}]" "gunicorn>=23,<24"

# Instance configuration: platform settings (backend-owned) + UI settings.
COPY backend/config/invenio.cfg ${INVENIO_INSTANCE_PATH}/platform.cfg
COPY frontend/config/invenio.cfg ${INVENIO_INSTANCE_PATH}/invenio.cfg
COPY frontend/templates/ ${INVENIO_INSTANCE_PATH}/templates/

# ---------------------------------------------------------------------------
# Asset build: collect static files and build the JS/CSS bundles.
FROM builder AS assets

ARG NPM_CONFIG_REGISTRY=https://registry.npmjs.org/
ARG PNPM_VERSION=10
ENV NPM_CONFIG_REGISTRY=${NPM_CONFIG_REGISTRY} \
    NPM_CONFIG_UPDATE_NOTIFIER=false

COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules /usr/local/lib/node_modules
RUN ln -s ../lib/node_modules/npm/bin/npm-cli.js /usr/local/bin/npm \
 && ln -s ../lib/node_modules/npm/bin/npx-cli.js /usr/local/bin/npx

COPY frontend/assets/ ${INVENIO_INSTANCE_PATH}/assets/
COPY frontend/static/ ${INVENIO_INSTANCE_PATH}/static/

# The config files require platform secrets to load; the asset build never
# connects to a service, so throw-away values are used for this step only.
RUN --mount=type=secret,id=extra_ca,required=false \
    --mount=type=cache,target=/root/.local/share/pnpm/store \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
 && npm install --global "pnpm@${PNPM_VERSION}" \
 && export INVENIO_SECRET_KEY=asset-build-only POSTGRES_PASSWORD=asset-build-only \
           RABBITMQ_DEFAULT_PASS=asset-build-only \
 && invenio collect --verbose \
 && invenio webpack buildall

# ---------------------------------------------------------------------------
# Frontend tests (Jest) run inside the assembled asset project so that they
# resolve the same packages and aliases as the production bundles.
FROM assets AS test
COPY frontend/tests/ /opt/frontend-tests/tests/
COPY frontend/package.json frontend/jest.config.js frontend/babel.config.js /opt/frontend-tests/
COPY invenio_app_rdm/theme/assets/semantic-ui/js/ /opt/frontend-src/js/
WORKDIR /opt/frontend-tests
ENV RDM_JS_SRC=/opt/frontend-src/js \
    RDM_NODE_MODULES=/opt/invenio/var/instance/assets/node_modules
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -s /run/secrets/extra_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/extra_ca; fi \
 && npm install --no-audit --no-fund
CMD ["npm", "test"]

# ---------------------------------------------------------------------------
FROM python-base AS runtime

LABEL org.opencontainers.image.title="invenio-rdm-frontend" \
      org.opencontainers.image.description="InvenioRDM UI application with compiled web assets" \
      org.opencontainers.image.licenses="MIT"

COPY --from=builder /opt/venv /opt/venv
COPY --from=builder ${INVENIO_INSTANCE_PATH}/ ${INVENIO_INSTANCE_PATH}/
COPY --from=assets ${INVENIO_INSTANCE_PATH}/static/ ${INVENIO_INSTANCE_PATH}/static/
COPY --chmod=0755 docker/scripts/ /opt/invenio/bin/

RUN mkdir -p ${INVENIO_INSTANCE_PATH}/data \
 && chown -R invenio:invenio /opt/invenio

USER invenio
WORKDIR /opt/invenio
EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=5 \
  CMD curl -fsS http://localhost:5000/ping || exit 1

ENTRYPOINT ["tini", "--", "/opt/invenio/bin/entrypoint.sh"]
CMD ["ui"]

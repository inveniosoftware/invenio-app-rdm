# syntax=docker/dockerfile:1.7
# SPDX-License-Identifier: MIT
#
# Backend image: REST API, Celery worker, Celery beat and the init job.
# It contains the Python application only. No Node.js and no web assets.
#
# Build from the repository root:
#   docker build -f docker/backend/Dockerfile -t invenio-rdm-backend .
#
# Behind a TLS-inspecting proxy or with an internal package mirror, pass the
# CA bundle as a build secret and/or a mirror URL:
#   docker build --secret id=extra_ca,src=/path/ca.pem \
#     --build-arg PIP_INDEX_URL=https://mirror/simple ...

ARG UBUNTU_VERSION=24.04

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

# Compile translations (the .mo files are not versioned) and install the
# package with its runtime extras plus the WSGI server.
RUN --mount=type=secret,id=extra_ca,required=false \
    --mount=type=cache,target=/root/.cache/pip \
    if [ -s /run/secrets/extra_ca ]; then export PIP_CERT=/run/secrets/extra_ca; fi \
 && pip install "babel>=2.12" \
 && pybabel compile --use-fuzzy -d invenio_app_rdm/translations \
 && pip install ".[${PYTHON_EXTRAS}]" "gunicorn>=23,<24"

# ---------------------------------------------------------------------------
FROM python-base AS runtime

LABEL org.opencontainers.image.title="invenio-rdm-backend" \
      org.opencontainers.image.description="InvenioRDM REST API, Celery worker and beat" \
      org.opencontainers.image.licenses="MIT"

COPY --from=builder /opt/venv /opt/venv
COPY --chmod=0755 docker/scripts/ /opt/invenio/bin/
COPY backend/config/invenio.cfg ${INVENIO_INSTANCE_PATH}/invenio.cfg

RUN mkdir -p ${INVENIO_INSTANCE_PATH}/data ${INVENIO_INSTANCE_PATH}/archive \
 && chown -R invenio:invenio /opt/invenio

USER invenio
WORKDIR /opt/invenio
EXPOSE 5000
VOLUME ["/opt/invenio/var/instance/data"]

# Health of the API role; worker and beat override it in Compose.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=5 \
  CMD curl -fsS http://localhost:5000/api/ping || exit 1

ENTRYPOINT ["tini", "--", "/opt/invenio/bin/entrypoint.sh"]
CMD ["api"]

# ---------------------------------------------------------------------------
# Test image: the package installed in editable mode with test extras.
# Used by docker/backend/docker-compose.test.yml to run the pytest suite
# against the real services.
FROM builder AS test

RUN --mount=type=secret,id=extra_ca,required=false \
    --mount=type=cache,target=/root/.cache/pip \
    if [ -s /run/secrets/extra_ca ]; then export PIP_CERT=/run/secrets/extra_ca; fi \
 && pip install -e ".[tests,${PYTHON_EXTRAS}]"

COPY tests ./tests
COPY .git-blame-ignore-revs .editorconfig ./
CMD ["python", "-m", "pytest"]

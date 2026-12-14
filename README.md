<!--
SPDX-FileCopyrightText: 2019 CERN.
SPDX-FileCopyrightText: 2019 Northwestern University.
SPDX-License-Identifier: MIT
-->

# Invenio App RDM

[![CI](https://github.com/inveniosoftware/invenio-app-rdm/workflows/CI/badge.svg)](https://github.com/inveniosoftware/invenio-app-rdm/actions?query=workflow%3ACI)
[![License](https://img.shields.io/github/license/inveniosoftware/invenio-app-rdm.svg)](https://github.com/inveniosoftware/invenio-app-rdm/blob/master/LICENSE)

Turn-key research data management platform, organised here as two
independently deployable components:

- **Backend**: REST API, Celery worker and schedulers, platform services
  (PostgreSQL, OpenSearch, Redis, RabbitMQ, file storage).
- **Frontend**: UI application (server-rendered pages, React apps, theme,
  compiled assets) behind an nginx reverse proxy that routes `/api` to the
  backend.

Upstream documentation: https://inveniordm.docs.cern.ch

## Repository layout

| Path | Purpose |
| --- | --- |
| `invenio_app_rdm/` | The `invenio-app-rdm` Python package (views, templates, React sources, config defaults, tasks, CLI) |
| `backend/` | Backend configuration (`config/invenio.cfg`) and guide |
| `frontend/` | UI configuration, instance theme and assets, template overrides, Jest tests |
| `docker/backend/` | Backend image, Compose stack, test stack, `.env.example` |
| `docker/frontend/` | Frontend image, Compose stack, nginx config, `.env.example` |
| `docker/scripts/` | Container entrypoint, init job, wait-for-services, gunicorn config, `create-env.py` |
| `docker-compose.yml` | Complete environment (includes both stacks) |
| `tests/` | Python test suite |
| `docs/` | [Architecture](docs/ARCHITECTURE.md), [Docker deployment](docs/DOCKER_DEPLOYMENT.md), [Refactoring report](docs/REFACTORING_REPORT.md) |

## Quick start

```bash
sudo sysctl -w vm.max_map_count=262144        # OpenSearch requirement (Linux hosts)
python3 docker/scripts/create-env.py          # creates the git-ignored .env files with random secrets
docker compose up -d --build
open http://localhost:8080
```

Run one component on its own:

```bash
docker compose -f docker/backend/docker-compose.yml up -d    # API on http://localhost:5001/api
docker compose -f docker/frontend/docker-compose.yml up -d   # site on http://localhost:8080
```

## Development workflow

| Task | Command |
| --- | --- |
| Backend tests (real services in Docker) | `docker compose -f docker/backend/docker-compose.test.yml run --rm --build tests` |
| Backend tests (host, as upstream) | `./run-tests.sh` |
| Frontend tests | `docker build -f docker/frontend/Dockerfile --target test -t rdm-fe-test . && docker run --rm rdm-fe-test` |
| JavaScript lint | `./run-js-linter.sh -i` |
| Rebuild after a code change | `docker compose up -d --build` |
| Logs | `docker compose logs -f api ui worker` |

Customisation for an organisation (branding, templates, React overrides)
goes into `frontend/`; platform settings go into `backend/config/invenio.cfg`
and the `.env` files. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

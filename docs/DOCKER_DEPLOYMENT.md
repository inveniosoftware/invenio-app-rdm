# Docker deployment

All commands run from the repository root. Docker Engine 24+ with the Compose
plugin 2.24+ is required (Compose `include` and `env_file.required`).

## 1. Prerequisites

| Resource | Minimum for local use |
| --- | --- |
| CPU / RAM | 4 cores, 8 GB (OpenSearch alone takes 1 GB) |
| Disk | 10 GB for images and volumes |
| Host kernel | `vm.max_map_count >= 262144` for OpenSearch: `sudo sysctl -w vm.max_map_count=262144` |
| Network at build time | PyPI, npm registry, Docker Hub, Ubuntu archive (or internal mirrors, §8) |

## 2. Environment configuration

```bash
python3 docker/scripts/create-env.py
```

This creates `docker/backend/.env` and `docker/frontend/.env` from the
`.env.example` files and fills the empty secrets (`INVENIO_SECRET_KEY`,
`POSTGRES_PASSWORD`, `RABBITMQ_DEFAULT_PASS`) with random values. Both files are
git-ignored and readable only by you. Edit them as needed:

| File | Read by | Contents |
| --- | --- | --- |
| `docker/backend/.env` | db, cache, mq, search, init, api, worker, beat, scheduler, **ui** | Secrets, service hosts, public URLs, mail, DOI, storage |
| `docker/frontend/.env` | ui, proxy | Branding, public port, upstreams, UI process count |

To create a first administrator, add before the first start:

```
INVENIO_ADMIN_EMAIL=you@example.org
INVENIO_ADMIN_PASSWORD=<a strong password>
```

### Development vs production

| Setting | Development | Production |
| --- | --- | --- |
| `APP_FORCE_HTTPS` | `false` (plain HTTP on :8080) | `true` (HTTPS redirect, HSTS, secure cookies) |
| `SITE_UI_URL` / `SITE_API_URL` | `http://localhost:8080`, `.../api` | `https://repository.example.org`, `.../api` |
| `TRUSTED_HOSTS` | `localhost,127.0.0.1` | the public host names only |
| `OPENSEARCH_DISABLE_SECURITY` | `true` | `false`, with TLS and credentials |
| `MAIL_SUPPRESS_SEND` | `true` | `false`, with `MAIL_SERVER` etc. |
| Secrets | random values in `.env` | injected by the orchestrator or a vault (`INVENIO_SECRET_KEY`, `POSTGRES_PASSWORD`, `RABBITMQ_DEFAULT_PASS`, `REDIS_PASSWORD`) |
| TLS | none | terminate at a load balancer in front of `proxy`, or extend `docker/frontend/nginx/default.conf.template` |

Any Invenio setting can also be set as `INVENIO_<KEY>=<python literal>` in an
`.env` file; it overrides the configuration files.

## 3. Build images independently

```bash
docker build -f docker/backend/Dockerfile  -t invenio-rdm-backend:latest  .
docker build -f docker/frontend/Dockerfile -t invenio-rdm-frontend:latest .
```

or through Compose:

```bash
docker compose -f docker/backend/docker-compose.yml  build
docker compose -f docker/frontend/docker-compose.yml build
```

| Image | Contents | Size (measured) |
| --- | --- | --- |
| `invenio-rdm-backend` | Ubuntu 24.04, Python 3.12, package + `opensearch2,s3` extras, gunicorn | 1.26 GB |
| `invenio-rdm-frontend` | Same Python runtime + compiled assets in `static/` (64 MB). No Node.js | 1.43 GB |

Build arguments: `PYTHON_EXTRAS` (default `opensearch2,s3`; add `saml` for
SAML SSO), `PIP_INDEX_URL`, `NPM_CONFIG_REGISTRY`, `UBUNTU_VERSION`,
`NODE_IMAGE`, `PNPM_VERSION`.

## 4. Run the backend alone

```bash
docker compose -f docker/backend/docker-compose.yml up -d
docker compose -f docker/backend/docker-compose.yml ps
curl http://localhost:5001/api/records
```

Start-up order: `db`, `cache`, `mq`, `search` become healthy → `init` runs
and exits 0 → `api`, `worker`, `beat`, `scheduler` start. On first start
`init` creates tables, indices, roles and custom fields, and queues the
vocabulary fixtures; the worker loads them over the next 1 to 3 minutes. On
later starts `init` detects the existing database and only re-declares queues.

The API is published on `127.0.0.1:5001` (`API_BIND`, `API_PORT`) for
standalone use and tools; in the complete environment clients use
`http://localhost:8080/api` through the proxy.

## 5. Run the frontend alone

The frontend needs the platform services, so the backend stack must be
running (on the same Docker host, or with `POSTGRES_HOST`, `OPENSEARCH_HOST`,
`REDIS_HOST`, `RABBITMQ_HOST` pointing to remote services).

```bash
docker compose -f docker/frontend/docker-compose.yml up -d
open http://localhost:8080
```

The proxy starts even if the backend API is down; `/api` then answers 502
until the `api` service is reachable.

## 6. Run the complete environment

```bash
python3 docker/scripts/create-env.py     # first time only
docker compose up -d --build
docker compose ps                         # 10 services healthy, init exited (0)
open http://localhost:8080
```

## 7. Operate

| Task | Command |
| --- | --- |
| Stop (keep data) | `docker compose down` |
| Stop and delete all data | `docker compose down --volumes` (irreversible) |
| Restart one service | `docker compose restart api` |
| Rebuild after code changes | `docker compose up -d --build api worker beat scheduler ui` |
| Logs of all services | `docker compose logs -f` |
| Logs of one service | `docker compose logs -f --tail 200 worker` |
| Invenio shell | `docker compose exec api invenio shell` |
| Create a user | `docker compose exec api invenio users create user@example.org --password '<pw>' --active --confirm` |
| Personal access token | `docker compose exec api invenio tokens create -n cli -u user@example.org` |
| Rebuild search indices | `docker compose exec api invenio rdm rebuild-all-indices` |
| Backend test suite | `docker compose -f docker/backend/docker-compose.test.yml run --rm --build tests` |
| Frontend tests | `docker build -f docker/frontend/Dockerfile --target test -t rdm-fe-test . && docker run --rm rdm-fe-test` |

Persistent volumes (prefix `invenio-rdm_`): `db_data`, `search_data`,
`mq_data`, `cache_data`, `files_data`. Back up `db_data` and `files_data`
(the system of record); the search index can be rebuilt from the database.

## 8. Restricted networks and internal mirrors

```bash
docker build \
  --secret id=extra_ca,src=/etc/ssl/certs/corporate-ca.pem \
  --build-arg PIP_INDEX_URL=https://nexus.example.org/repository/pypi/simple \
  --build-arg NPM_CONFIG_REGISTRY=https://nexus.example.org/repository/npm/ \
  -f docker/frontend/Dockerfile -t invenio-rdm-frontend .
```

The `extra_ca` secret is used only during `RUN` steps and never stored in
an image layer. For fully offline sites, build and push the images in a
connected zone, then import them into the internal registry and set
`BACKEND_IMAGE` / `FRONTEND_IMAGE`.

## 9. Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `search` exits, log mentions `max virtual memory areas` | Raise `vm.max_map_count` on the host (§1). |
| `error setting rlimit type 7: operation not permitted` | The host forbids raising container limits. In `docker/backend/.env` set `OPENSEARCH_MEMORY_LOCK=false`, `OPENSEARCH_MEMLOCK` and `OPENSEARCH_NOFILE` to the host's hard limits (`ulimit -Hl`, `ulimit -Hn`). |
| `Environment variable ... is required but not set` | A secret is empty in `docker/backend/.env`; run `create-env.py` or fill it. |
| Every page redirects to `https://` | `APP_FORCE_HTTPS=true` while serving plain HTTP; set `false` for local use. |
| `400 Bad Request` / untrusted host | Add the host name to `TRUSTED_HOSTS`. |
| Deposit form: "Invalid value" for resource type | Vocabulary fixtures are still loading; check `docker compose logs worker` and retry after it is idle. |
| `/api` returns 502 through the proxy | The backend `api` service is not running or not healthy yet. |
| Login works on pages but API calls return 403 | `INVENIO_SECRET_KEY` or the Redis host differs between UI and API; both must read the same `docker/backend/.env`. |
| Asset build fails with `Cannot find module '@templates/...'` | `frontend/assets/templates/custom_fields` and `search` must exist (kept with `.gitkeep`). |
| Build cannot reach PyPI or npm (TLS errors) | Pass the proxy CA with `--secret id=extra_ca,src=...` and/or a mirror (§8). |

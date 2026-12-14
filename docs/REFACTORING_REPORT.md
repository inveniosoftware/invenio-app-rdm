# Refactoring report: frontend/backend separation

| | |
| --- | --- |
| Branch | `refactor/frontend-backend-separation` (local, created from `master` at `1a73512`) |
| Date | 14 December 2026 |
| State | Uncommitted working tree on the branch. Nothing committed or pushed. |

## 1. Original architecture

- One Python package, `invenio_app_rdm/`, mixing UI views, templates, React
  sources, LESS theme, API blueprint, Celery tasks, CLI, fixtures and
  upgrade scripts. It is a "flavour" package: an InvenioRDM instance installs
  it and the Invenio framework loads it through entry points.
- No deployment assets: no Dockerfile, Compose file, instance configuration
  or process definitions (only a `.dockerignore` inherited from a template).
- Test tooling: `run-tests.sh` (pytest with services started by
  `docker-services-cli` on localhost); no JavaScript unit tests (0 test files
  for 134 JS sources).
- Configuration: package defaults with placeholder secrets and `localhost`
  service URLs in `invenio_app_rdm/config.py`.

## 2. Key finding: where the frontend/backend boundary really is

InvenioRDM is not a single-page application in front of an API. It has two
Flask applications built from the same package by `invenio_app.factory`:

- `create_api` (`invenio_app.wsgi_rest`): REST API, entry points
  `invenio_base.api_apps` / `api_blueprints`.
- `create_ui` (`invenio_app.wsgi_ui`): HTML pages, entry points
  `invenio_base.apps` / `blueprints`. Pages are rendered server-side by calling
  the same Python service layer, then React apps in the page call `/api`.

So the supported, clean separation is at the **application and deployment**
level (UI app vs API app and workers), not a split of the Python package.
This branch implements that separation and leaves the package layout intact.

## 3. Changes implemented

### Added

| Path | Purpose |
| --- | --- |
| `backend/config/invenio.cfg` | Platform configuration from environment variables; builds DB, Redis, RabbitMQ, OpenSearch URLs from component variables; refuses to start without required secrets; production-safe defaults (HTTPS, secure cookies) |
| `backend/README.md` | Backend guide and code map |
| `frontend/config/invenio.cfg` | UI-only settings (branding, deposit form, rspack/pnpm asset build); executes the platform file first |
| `frontend/assets/` | Instance theme layer: `less/theme.config`, `less/site/globals/site.{variables,overrides}`, `js/.../overridableRegistry/mapping.js`, `templates/{custom_fields,search}/` (adapted from cookiecutter-invenio-rdm, MIT) |
| `frontend/static/`, `frontend/templates/` | Instance static files and Jinja overrides (empty, ready for QMIC branding) |
| `frontend/tests/*.test.js`, `package.json`, `jest.config.js`, `babel.config.js` | 27 Jest tests: admin API route contract, deposit section rules, an architecture guard on `/api` URLs |
| `frontend/README.md` | Frontend guide and code map |
| `docker/backend/Dockerfile` | Stages `python-base`, `builder`, `runtime` (API/worker/beat/scheduler/init), `test` |
| `docker/backend/docker-compose.yml` | PostgreSQL, Redis, RabbitMQ, OpenSearch, init, api, worker, beat, scheduler; healthchecks, volumes, `invenio-rdm` network |
| `docker/backend/docker-compose.test.yml` | Throw-away services + pytest run (Docker-only replacement for `run-tests.sh`) |
| `docker/backend/.env.example` | Platform variables and secrets (empty) |
| `docker/frontend/Dockerfile` | Stages `python-base`, `builder`, `assets` (Node 22, pnpm, `invenio collect`, `invenio webpack buildall`), `test` (Jest), `runtime` (no Node) |
| `docker/frontend/docker-compose.yml` | `ui` and `proxy` (nginx); joins the `invenio-rdm` network |
| `docker/frontend/nginx/default.conf.template` | `/` → UI, `/api` → API, lazy DNS resolution, forwarded headers, request ids |
| `docker/frontend/.env.example` | Branding, port, upstreams |
| `docker/scripts/` | `entrypoint.sh` (roles api, ui, worker, beat, scheduler, init), `init.sh` (idempotent setup), `wait_for_services.py`, `gunicorn.conf.py`, `create-env.py` |
| `docker-compose.yml` | Complete environment via Compose `include` of both stacks |
| `docs/ARCHITECTURE.md`, `docs/DOCKER_DEPLOYMENT.md`, this report | Documentation |

### Modified

| File | Change |
| --- | --- |
| `README.md` | Repository layout, quick start, development workflow |
| `.gitignore` | Ignore `.env` files (keep `.env.example`), frontend test tooling |
| `.dockerignore` | Exclude VCS, env files, caches, build output, docs from build contexts |

### Not moved (deliberately)

`invenio_app_rdm/**`, `tests/`, `pyproject.toml`, `run-tests.sh`,
`run-js-linter.sh`, `.eslintrc.yml` are unchanged (`git diff master` on these
paths is empty). Reasons in §4.

## 4. Architectural decisions

1. **Keep the Python package layout.** Entry points in `pyproject.toml`,
   template lookup per blueprint, `WebpackThemeBundle(__name__, "assets")` and
   persisted Celery task names all depend on module paths. Moving
   `theme/assets` or `records_ui` to top-level `frontend/` would drop them from
   the wheel and break `invenio webpack`; renaming modules would break other
   Invenio packages and instances that import them. It would also turn every
   future merge from upstream InvenioRDM into a conflict.
2. **Split by application role.** Backend image runs `wsgi_rest` and Celery;
   frontend image runs `wsgi_ui` with compiled assets. Each can be built,
   deployed, scaled and restarted on its own.
3. **One platform configuration, layered UI configuration.** The UI needs the
   same DB/search/cache/broker/secret; the frontend image installs the backend
   file as `platform.cfg` and adds UI settings, avoiding two copies.
4. **Separate JavaScript toolchain.** Node.js, pnpm and npm packages exist only
   in the frontend `assets` stage. The backend image has no Node and no assets.
5. **Two self-contained Dockerfiles** (about 25 lines of identical Python
   setup) so that each image builds independently from source; a shared base
   image would couple the builds.
6. **Fixed project and network name `invenio-rdm`** so the stacks can run
   separately or together through `include` without duplicated definitions.
7. **Reverse proxy owned by the frontend stack** as the single public entry
   point; it resolves upstreams per request so the frontend starts without
   the backend.
8. **Ubuntu 24.04 base** with Python 3.12 (`requires-python >= 3.9`), as in
   the Ubuntu archives; Debian mirrors were not reachable from the build
   environment, and Ubuntu is common on-premises.
9. **Additional CA and mirrors as build inputs** (`--secret id=extra_ca`,
   `PIP_INDEX_URL`, `NPM_CONFIG_REGISTRY`) for corporate proxies and offline
   sites; secrets never land in image layers.

## 5. Framework-related limitations

- The UI container cannot run without the platform services (PostgreSQL,
  OpenSearch, Redis, RabbitMQ, files). "Frontend alone" means separate
  containers and lifecycle, not separate data access.
- The UI image needs the full Python dependency set (same as the backend).
- Frontend source code stays in `invenio_app_rdm/theme/assets` and
  `**/templates`; `frontend/` holds the instance layer that overrides it.
- UI and API must share `SECRET_KEY`, the Redis session store and one public
  origin for the browser session to work on API calls.
- Vocabulary fixtures load asynchronously through the worker after `init`;
  the deposit form shows "Invalid value" for resource types until it finishes
  (1 to 3 minutes on first start).

## 6. Tests executed and results

All commands below were run on this branch in this session.

| Area | Check | Result |
| --- | --- | --- |
| Git | Branch created from `master` with a clean tree; `master` and `origin/master` still at `1a73512`; no package, test or build file changed | Pass |
| Backend image | `docker build -f docker/backend/Dockerfile --target runtime` | Pass (1.26 GB) |
| Frontend image | `docker build -f docker/frontend/Dockerfile --target runtime`, incl. `invenio collect` + `invenio webpack buildall` | Pass after adding `frontend/assets/templates/*` (first build failed: missing `@templates` alias target). 64 MB of assets; no Node in runtime |
| Compose files | `docker compose config` for backend, frontend and root | Pass |
| Backend standalone | `docker compose -f docker/backend/docker-compose.yml up -d` | 8 services healthy, `init` exited 0 |
| Initialisation | `init` log: tables, files location, admin role, indices, custom fields, fixtures, queues, admin user | Pass |
| API availability | `GET /api/ping` 200, `GET /api/records` 200 | Pass |
| Authentication | anonymous `POST /api/records` 403; invalid bearer token 403; valid token `POST` 201 | Pass |
| Authorisation | second user editing the admin's record 403 | Pass |
| Business flow | create draft → publish 202 → anonymous read 200 → found in search after worker indexing | Pass |
| Frontend standalone | `docker compose -f docker/frontend/docker-compose.yml up -d` against running backend | `ui` and `proxy` healthy |
| UI pages via proxy | `/`, `/search`, record page (title rendered), JS bundle from `/static/dist` | All 200 |
| Frontend → backend | `/api/records`, `/api/ping` through proxy | 200 |
| Login and shared session | UI login form POST, then `/api/user/records` with the UI session cookie | 200, user's records returned |
| Authenticated UI | dashboard, administration, deposit form | 200 |
| Shared files | upload through API (`/api/records/{id}/draft/files`), download through UI (`/records/{id}/files/report.txt`) | Content identical |
| Integrated stack | `docker compose up -d` (root) | 10 services healthy, `init` exited 0 (detected existing DB) |
| Persistence | `down` (no `-v`) then `up`: record page, file download and search count unchanged | Pass |
| Logs | API/worker/UI/proxy/beat/scheduler/init logs | No errors; only expected warnings (stats indices created on first aggregation, insecure cookie warning on HTTP dev) |
| Backend tests | `docker compose -f docker/backend/docker-compose.test.yml run --rm tests` | **367 passed, 1 skipped**, coverage 54% (first run: 36 errors because the suite expects services on localhost; fixed by sharing one network namespace) |
| Frontend tests | `docker run --rm <frontend test image>` | **27 passed** (3 suites) |
| Dockerfile lint | hadolint on backend Dockerfile | Warnings only (unpinned apt/pip versions) |

Environment notes for reproducing here: builds used
`--network host --secret id=extra_ca,...` because this environment inspects
TLS; OpenSearch ran with `OPENSEARCH_MEMORY_LOCK=false`,
`OPENSEARCH_MEMLOCK=8192`, `OPENSEARCH_NOFILE=20000` because the host forbids
higher limits. `docker compose build` itself was not run here (it cannot pass
that CA); the equivalent `docker build` commands were.

## 7. Outstanding issues and recommendations

1. **Commit and review.** Nothing is committed. Review the diff, then commit on
   this branch and open a pull request when approved.
2. **TLS.** The proxy serves HTTP on port 8080. Production needs TLS at the
   proxy or a load balancer, `APP_FORCE_HTTPS=true`, and real host names.
3. **OpenSearch security.** Enable the security plugin (TLS + credentials) and
   add the matching `SEARCH_CLIENT_CONFIG` in `backend/config/invenio.cfg`.
4. **Static files.** The UI serves `/static` through gunicorn; for production
   traffic, let nginx serve them (shared volume or a static-only image).
5. **Pin versions.** Add a lock file (`uv.lock`/constraints) for reproducible
   Python builds; this repo is a library and has none. The base is a v15 beta
   (`15.0.0b10.dev0`); production should pin a stable release.
6. **CI.** Add a workflow that builds both images and runs the two test
   targets; the upstream CI workflow is unchanged.
7. **QMIC branding.** Port the open UI redesign (PR 1) into
   `frontend/assets/less/site/`, `frontend/static/images/` and
   `frontend/templates/` instead of the package theme.
8. **Kubernetes.** The role-based entrypoint and healthchecks map directly to
   Deployments (api, ui, worker, beat ×1, scheduler ×1), a Job (init) and an
   Ingress (proxy rules).

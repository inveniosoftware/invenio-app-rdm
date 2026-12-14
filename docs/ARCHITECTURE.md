# Architecture

This repository contains `invenio-app-rdm`, the Python package that assembles
about 30 Invenio modules into the InvenioRDM product, plus the configuration,
container images and documentation needed to run it as two independently
deployable components: a **backend** and a **frontend**.

## 1. Directory structure

```
invenio-app-rdm/
├── invenio_app_rdm/            Python package (unchanged layout, see §6)
│   ├── config.py, ext.py       defaults + extension          (shared)
│   ├── cli.py, tasks.py        `invenio rdm` CLI, Celery tasks (backend)
│   ├── views.py                API blueprint registration     (backend)
│   ├── administration/         admin views + moderation API   (frontend + backend)
│   ├── records_ui/             record, deposit, preview views (frontend)
│   ├── communities_ui/ requests_ui/ users_ui/                 (frontend)
│   ├── theme/                  templates, LESS, React, webpack (frontend)
│   ├── fixtures/ upgrade_scripts/ redirector/ utils/          (backend)
│   └── translations/           Python + Jinja catalogues      (shared)
├── backend/
│   ├── config/invenio.cfg      platform configuration (env-driven, no secrets)
│   └── README.md
├── frontend/
│   ├── config/invenio.cfg      UI-only configuration (loads the platform file)
│   ├── assets/                 instance theme: theme.config, site LESS, JS overrides
│   ├── static/  templates/     instance static files and template overrides
│   ├── tests/                  Jest unit and API-contract tests
│   ├── package.json, jest.config.js, babel.config.js
│   └── README.md
├── docker/
│   ├── backend/                Dockerfile, docker-compose.yml, docker-compose.test.yml, .env.example
│   ├── frontend/               Dockerfile, docker-compose.yml, nginx/, .env.example
│   └── scripts/                entrypoint, init, wait-for-services, gunicorn config, create-env
├── tests/                      Python test suite (pytest-invenio)
├── docs/                       ARCHITECTURE.md, DOCKER_DEPLOYMENT.md, REFACTORING_REPORT.md
└── docker-compose.yml          complete environment (includes both stacks)
```

## 2. Runtime view

```
                 Browser (HTML pages + React apps calling /api/...)
                                     │
                         ┌───────────▼───────────┐
                         │  proxy (nginx)        │   frontend stack
                         │  /      → ui:5000     │
                         │  /api   → api:5000    │
                         └──────┬─────────┬──────┘
                 ┌──────────────▼──┐   ┌──▼──────────────────────┐
  frontend stack │ ui (gunicorn)   │   │ api (gunicorn, /api)    │ backend stack
                 │ invenio_app.    │   │ invenio_app.wsgi_rest   │
                 │ wsgi_ui + static│   ├─────────────────────────┤
                 └────────┬────────┘   │ worker, beat, scheduler │
                          │            │ (Celery)                │
                          │            └───────────┬─────────────┘
                          └──────────┬─────────────┘
          ┌──────────────┬───────────┼──────────────┬─────────────┐
     PostgreSQL       OpenSearch   Redis         RabbitMQ     files volume / S3
        (db)           (search)    (cache)          (mq)       (files_data)
                                                                backend stack
```

| Service | Image | Role | Owner |
| --- | --- | --- | --- |
| `proxy` | `nginx:1.27-alpine` | Public entry point, routes `/` and `/api` | frontend |
| `ui` | `invenio-rdm-frontend` | `invenio_app.wsgi_ui`: server-rendered pages, compiled assets under `/static` | frontend |
| `api` | `invenio-rdm-backend` | `invenio_app.wsgi_rest`: REST API mounted at `/api` | backend |
| `worker` | `invenio-rdm-backend` | Celery worker: indexing, fixtures, notifications, stats | backend |
| `beat` | `invenio-rdm-backend` | Celery beat: the 17 periodic tasks of `CELERY_BEAT_SCHEDULE` | backend |
| `scheduler` | `invenio-rdm-backend` | Celery beat with `invenio_jobs` `RunScheduler` (admin "Jobs") | backend |
| `init` | `invenio-rdm-backend` | One-off, idempotent setup: tables, indices, roles, fixtures, queues | backend |
| `db` | `postgres:17-alpine` | System of record | backend |
| `search` | `opensearchproject/opensearch:2.19.3` | Search and statistics indices | backend |
| `cache` | `redis:7-alpine` | Cache (db 0), sessions (1), Celery results (2), rate limits (3), community identities (4) | backend |
| `mq` | `rabbitmq:3.13-alpine` | Celery broker, indexing and statistics queues | backend |

Every service listed is required by the repository configuration
(`invenio_app_rdm/config.py`): `SQLALCHEMY_DATABASE_URI`, `SEARCH_HOSTS`,
`CACHE_REDIS_URL`, `ACCOUNTS_SESSION_REDIS_URL`, `RATELIMIT_STORAGE_URI`,
`BROKER_URL`, `CELERY_RESULT_BACKEND` and `CELERY_BEAT_SCHEDULE`. No optional
tool (pgAdmin, Flower, OpenSearch Dashboards, MinIO) is included.

## 3. Backend architecture

The backend is the REST API application and the background processing,
built from the same Python package:

- **Application initialisation:** `invenio_app.factory.create_api` loads the
  `invenio_base.api_apps` and `invenio_base.api_blueprints` entry points, for
  example `InvenioAppRDM` (`invenio_app_rdm/ext.py`) and the administration
  moderation-requests resource (`invenio_app_rdm/views.py`).
- **Configuration:** package defaults (`invenio_app_rdm/config.py`) →
  `backend/config/invenio.cfg` (instance file built from environment
  variables) → `INVENIO_*` environment variables (highest precedence).
- **Business logic and REST endpoints:** service and resource layers of
  `invenio-rdm-records`, `invenio-communities`, `invenio-requests`,
  `invenio-users-resources`, `invenio-vocabularies`. Permission policies
  (`RDMRecordPermissionPolicy`) run in the service layer, so authorisation is
  identical for API calls and server-rendered pages.
- **Database models and migrations:** SQLAlchemy models and Alembic recipes
  of the Invenio modules; data migrations between InvenioRDM versions in
  `invenio_app_rdm/upgrade_scripts/`.
- **Authentication:** Flask-Security sessions (Redis-backed) for browsers,
  OAuth2 personal access tokens (`Authorization: Bearer`) for API clients,
  optional OAuth/OIDC (`invenio-oauthclient`) and SAML (`saml` extra).
- **Workers and schedules:** `invenio_app.celery` application; this package
  contributes `invenio_app_rdm.tasks.file_integrity_report` and the
  `CELERY_BEAT_SCHEDULE` in `config.py`.
- **Search and indexing:** records are indexed asynchronously through
  RabbitMQ queues consumed by the worker; `invenio rdm rebuild-all-indices`
  (`invenio_app_rdm/cli.py`) rebuilds indices from the database.

## 4. Frontend architecture

The frontend is the UI application and its web assets:

- **Pages and routing:** Flask blueprints registered through
  `invenio_base.blueprints` (`records_ui`, `communities_ui`, `requests_ui`,
  `users_ui`, `theme`, `administration`, `redirector`). Routes are configured
  in `APP_RDM_ROUTES` and `APP_RDM_USER_DASHBOARD_ROUTES` (`config.py`).
  Menus are registered in `invenio_app_rdm/ext.py` (`init_menu`).
- **Templates:** Jinja templates under `invenio_app_rdm/**/templates/`,
  overridable per instance from `frontend/templates/`.
- **UI components:** React 18 applications (deposit form, search, dashboards,
  landing page widgets, administration) in
  `invenio_app_rdm/theme/assets/semantic-ui/js/invenio_app_rdm/`, declared as
  26 webpack entries in `invenio_app_rdm/theme/webpack.py`. Components can be
  replaced without forking through the `react-overridable` registry
  (`frontend/assets/js/invenio_app_rdm/overridableRegistry/mapping.js`).
- **Styling and branding:** Semantic UI LESS theme in the package, with the
  instance layer in `frontend/assets/less/` (`theme.config`,
  `site/globals/site.variables`, `site.overrides`). QMIC branding belongs in
  that layer and in `frontend/config/invenio.cfg` (`THEME_*` keys).
- **API communication:** React apps call the REST API with relative URLs
  (`/api/records`, `/api/communities`, `/api/users`, `/api/vocabularies`, ...)
  through `axios`-based clients in `react-invenio-forms` and
  `react-searchkit`. `frontend/tests/apiContract.test.js` enforces that no
  absolute backend URL is used.
- **Dependencies:** JavaScript dependencies are declared per package in
  `webpack.py` and assembled by `invenio webpack buildall` (rspack + pnpm).
  They are installed only in the frontend image build stage.

## 5. API communication and service discovery

1. **Browser → backend:** the browser only knows the public origin
   (`SITE_UI_URL`). The proxy forwards `/api/*` to `API_UPSTREAM`
   (default `api:5000`) and everything else to `UI_UPSTREAM` (`ui:5000`).
   Both are Docker DNS names on the shared `invenio-rdm` network, resolved per
   request so the proxy starts before the backend.
2. **Shared session:** a user who logs in on a UI page receives a session
   cookie stored in Redis. The API accepts it because both applications share
   `SECRET_KEY` and `ACCOUNTS_SESSION_REDIS_URL`, and because the cookie is
   sent to the same origin. Writes from the browser carry a CSRF token
   (`REST_CSRF_ENABLED = True`).
3. **Absolute links in API responses:** the API builds links from
   `SITE_UI_URL` and `SITE_API_URL` (`links.self_html`, `links.self`), so these
   must be the public URLs.
4. **UI server-side → platform:** the UI application does not call the API
   over HTTP. It calls the Python service layer in-process and therefore
   connects directly to PostgreSQL, OpenSearch, Redis, RabbitMQ and the file
   storage (see §6).

## 6. Shared components and framework constraints

| Shared element | Why it cannot be split |
| --- | --- |
| Python package `invenio_app_rdm` | Both applications are built by `invenio_app` factories from the same entry points. UI views and API resources call the same service classes. Splitting the package would break the public import paths and entry point names used by Invenio and by instances (for example the Celery task name `invenio_app_rdm.tasks.file_integrity_report` stored in schedules). |
| Platform configuration (`backend/config/invenio.cfg`) | The UI renders pages through the service layer, so it needs the same database, search, cache, broker and `SECRET_KEY`. The frontend image installs it as `platform.cfg` and `frontend/config/invenio.cfg` executes it first; nothing is duplicated. |
| Files volume (`files_data`) | The UI streams downloads and previews (`record_file_download`, `record_file_preview`); the API receives uploads. Both need the storage. With S3 storage this becomes a bucket instead of a volume. |
| Python dependencies | The UI image needs the full Python dependency set for the reason above. The separation is in the JavaScript toolchain: Node.js, pnpm and npm packages exist only in the frontend build stage, and the backend image contains no Node.js and no assets. |
| Frontend sources inside the package | `WebpackThemeBundle(__name__, "assets", ...)` resolves the bundle relative to `invenio_app_rdm/theme/`, and Jinja templates are resolved per blueprint. Moving them out of the package would break `pip install` (the wheel would miss them) and the `invenio webpack` build. The instance-level `frontend/` directory is where new frontend work goes. |

What this means: the backend can be deployed, scaled and restarted without the
frontend. The frontend can be built, deployed, scaled and restarted without
the backend containers, but it requires the platform services that the
backend stack provides.

## 7. External infrastructure dependencies

| Dependency | Version used | Required | Notes |
| --- | --- | --- | --- |
| PostgreSQL | 17 | yes | MySQL is supported by `invenio-db` but not used here |
| OpenSearch | 2.19 | yes | Elasticsearch 7 and OpenSearch 1 also supported via extras |
| Redis | 7 | yes | 5 logical databases |
| RabbitMQ | 3.13 | yes | Celery broker and statistics queues |
| File storage | Docker volume | yes | S3-compatible storage through `S3_ENDPOINT_URL` (`s3` extra installed) |
| SMTP server | any | for notifications | `MAIL_SUPPRESS_SEND=true` by default |
| DataCite | API | optional | `DATACITE_ENABLED` |
| Identity provider | OIDC or SAML | optional | `invenio-oauthclient`, `saml` extra |

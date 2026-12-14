# Backend

The backend is the REST API (`invenio_app.wsgi_rest`, served under `/api`)
and the background processing (Celery worker, Celery beat, invenio-jobs
scheduler), plus the one-off `init` job. It owns the platform services:
PostgreSQL, OpenSearch, Redis, RabbitMQ and file storage.

## What lives where

| Concern | Location |
| --- | --- |
| Platform configuration (env-driven, no secrets) | `backend/config/invenio.cfg` |
| Package defaults | `invenio_app_rdm/config.py` |
| Extension and app initialisation | `invenio_app_rdm/ext.py` (`InvenioAppRDM`, `finalize_app`) |
| API blueprint (admin moderation requests) | `invenio_app_rdm/views.py`, `invenio_app_rdm/administration/moderation/resources.py` |
| Celery tasks and schedule | `invenio_app_rdm/tasks.py`, `CELERY_BEAT_SCHEDULE` in `config.py` |
| CLI (`invenio rdm ...`) | `invenio_app_rdm/cli.py` |
| Fixtures (OAI sets, static pages) | `invenio_app_rdm/fixtures/` |
| Data migrations between versions | `invenio_app_rdm/upgrade_scripts/` |
| Records, communities, requests services and REST resources | dependencies: `invenio-rdm-records`, `invenio-communities`, `invenio-requests`, ... |
| Python tests | `tests/` (run with `docker/backend/docker-compose.test.yml`) |
| Container image, Compose stack, env template | `docker/backend/` |

The Python package layout is kept as is: Invenio loads it through entry
points, and other packages import its modules by path. See
`docs/ARCHITECTURE.md` §6.

## Configuration precedence

1. `invenio_app_rdm/config.py` and the other Invenio modules' defaults
2. `backend/config/invenio.cfg` (installed as `$INVENIO_INSTANCE_PATH/invenio.cfg`)
3. `INVENIO_<KEY>` environment variables

`invenio.cfg` builds the service URLs from component variables
(`POSTGRES_*`, `REDIS_*`, `RABBITMQ_*`, `OPENSEARCH_*`) so each password is
defined once, and it refuses to start when a required secret is missing.

## Run

```bash
python3 docker/scripts/create-env.py
docker compose -f docker/backend/docker-compose.yml up -d --build
curl http://localhost:5001/api/records
```

## Test

```bash
docker compose -f docker/backend/docker-compose.test.yml run --rm --build tests
docker compose -f docker/backend/docker-compose.test.yml down
```

Without Docker, `./run-tests.sh` still works as before.

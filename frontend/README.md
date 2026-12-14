# Frontend

The frontend is the InvenioRDM UI application (`invenio_app.wsgi_ui`):
server-rendered Jinja pages, the React applications that run in the browser,
the Semantic UI theme and the compiled web assets. It is published behind an
nginx reverse proxy that also routes `/api` to the backend.

## What lives where

| Concern | Location |
| --- | --- |
| UI configuration (branding, deposit form, asset build) | `frontend/config/invenio.cfg` |
| Instance theme: Semantic UI `theme.config`, site variables and overrides | `frontend/assets/less/` |
| React component overrides (`react-overridable`) | `frontend/assets/js/invenio_app_rdm/overridableRegistry/mapping.js` |
| Custom field and search templates for React apps | `frontend/assets/templates/` |
| Instance static files (logos, images) | `frontend/static/` |
| Jinja template overrides | `frontend/templates/` |
| Frontend tests (Jest) | `frontend/tests/` |
| Page views and routes (Flask blueprints) | `invenio_app_rdm/records_ui/`, `communities_ui/`, `requests_ui/`, `users_ui/`, `theme/views.py`, `administration/` |
| Package templates | `invenio_app_rdm/**/templates/` |
| React sources and package LESS theme | `invenio_app_rdm/theme/assets/semantic-ui/` |
| JavaScript dependencies and webpack entries | `invenio_app_rdm/theme/webpack.py` |
| Image, Compose stack, nginx config, env template | `docker/frontend/` |

The package sources stay inside `invenio_app_rdm/` because the asset build
and the template loader resolve them relative to the Python package (see
`docs/ARCHITECTURE.md` §6). Instance-specific work, including QMIC branding,
goes into this directory and overrides the package without forking it.

## Talking to the backend

- Browser code calls the REST API with relative URLs (`/api/...`). The proxy
  forwards them to the backend `api` service (`API_UPSTREAM`).
- The UI application itself renders pages through the Python service layer,
  so it shares the platform settings and secrets in `docker/backend/.env`.

## Build and run

```bash
docker build -f docker/frontend/Dockerfile -t invenio-rdm-frontend .
docker compose -f docker/frontend/docker-compose.yml up -d   # backend stack must be up
open http://localhost:8080
```

The image build runs `invenio collect` and `invenio webpack buildall`
(rspack + pnpm) in a build stage. Node.js is not in the runtime image.

## Tests

```bash
docker build -f docker/frontend/Dockerfile --target test -t rdm-frontend-test .
docker run --rm rdm-frontend-test
```

The tests run inside the assembled asset project, so they resolve the same
packages as the production bundles. They cover the admin API route builders,
deposit-form section rules and an architecture guard that keeps browser code
on relative `/api` URLs.

Lint (unchanged): `./run-js-linter.sh -i`.

#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
#
# Container entrypoint shared by the backend and frontend images.
#
# Usage: entrypoint.sh <role> [args...]
#   api        REST API (invenio_app.wsgi_rest) served by gunicorn under /api
#   ui         UI application (invenio_app.wsgi_ui) served by gunicorn
#   worker     Celery worker
#   beat       Celery beat (periodic tasks from CELERY_BEAT_SCHEDULE)
#   scheduler  Celery beat with the invenio-jobs scheduler (admin "Jobs")
#   init       One-off, idempotent platform initialisation (DB, indices, fixtures)
#   <other>    Executed as a command, e.g. "invenio shell" or "bash"
set -euo pipefail

role="${1:-api}"
shift || true

BIN_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LOG_LEVEL_LOWER="$(echo "${LOG_LEVEL:-info}" | tr '[:upper:]' '[:lower:]')"

wait_for_services() {
  if [[ "${WAIT_FOR_SERVICES:-true}" == "true" ]]; then
    python "${BIN_DIR}/wait_for_services.py"
  fi
}

case "${role}" in
  api)
    wait_for_services
    export SCRIPT_NAME=/api
    exec gunicorn --config "${BIN_DIR}/gunicorn.conf.py" "$@" invenio_app.wsgi_rest:application
    ;;
  ui)
    wait_for_services
    exec gunicorn --config "${BIN_DIR}/gunicorn.conf.py" "$@" invenio_app.wsgi_ui:application
    ;;
  worker)
    wait_for_services
    exec celery --app invenio_app.celery worker \
      --loglevel "${LOG_LEVEL_LOWER}" \
      --concurrency "${CELERY_CONCURRENCY:-2}" \
      --hostname "worker@%h" "$@"
    ;;
  beat)
    wait_for_services
    exec celery --app invenio_app.celery beat \
      --loglevel "${LOG_LEVEL_LOWER}" \
      --pidfile /tmp/celerybeat.pid \
      --schedule /tmp/celerybeat-schedule "$@"
    ;;
  scheduler)
    wait_for_services
    exec celery --app invenio_app.celery beat \
      --scheduler invenio_jobs.services.scheduler:RunScheduler \
      --loglevel "${LOG_LEVEL_LOWER}" \
      --pidfile /tmp/celery-scheduler.pid "$@"
    ;;
  init)
    wait_for_services
    exec "${BIN_DIR}/init.sh" "$@"
    ;;
  *)
    exec "${role}" "$@"
    ;;
esac

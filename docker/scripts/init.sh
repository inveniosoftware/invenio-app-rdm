#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
#
# Idempotent platform initialisation, run by the one-off "init" service.
# It mirrors the steps of `invenio-cli services setup` for a containerised
# instance. On an already initialised database it only (re)declares queues.
#
# Optional: set INVENIO_ADMIN_EMAIL and INVENIO_ADMIN_PASSWORD to create a
# first administrator account (the password is read from the environment and
# never printed).
set -euo pipefail

log() { echo "[init] $*"; }

already_initialised() {
  python - <<'PY'
import os, sys
import psycopg2
conn = psycopg2.connect(
    host=os.environ.get("POSTGRES_HOST", "db"),
    port=int(os.environ.get("POSTGRES_PORT", "5432")),
    user=os.environ.get("POSTGRES_USER", "invenio"),
    password=os.environ["POSTGRES_PASSWORD"],
    dbname=os.environ.get("POSTGRES_DB", "invenio"),
)
with conn, conn.cursor() as cur:
    cur.execute("SELECT to_regclass('public.accounts_user') IS NOT NULL")
    sys.exit(0 if cur.fetchone()[0] else 1)
PY
}

if already_initialised; then
  log "Database already initialised: skipping schema, index and fixture creation."
else
  log "Creating database tables..."
  invenio db init create
  log "Creating default files location at ${INVENIO_INSTANCE_PATH}/data ..."
  invenio files location create --default default-location "${INVENIO_INSTANCE_PATH}/data"
  log "Creating admin role and granting superuser access..."
  invenio roles create admin
  invenio access allow superuser-access role admin
  log "Creating search indices..."
  invenio index init
  log "Creating custom fields..."
  invenio rdm-records custom-fields init
  invenio communities custom-fields init
  log "Loading RDM fixtures (OAI sets, static pages)..."
  invenio rdm fixtures
  log "Loading vocabularies and records fixtures (this can take several minutes)..."
  invenio rdm-records fixtures
fi

log "Declaring message queues..."
invenio queues declare

if [[ -n "${INVENIO_ADMIN_EMAIL:-}" && -n "${INVENIO_ADMIN_PASSWORD:-}" ]]; then
  if invenio users create "${INVENIO_ADMIN_EMAIL}" --password "${INVENIO_ADMIN_PASSWORD}" --active --confirm >/dev/null 2>&1; then
    invenio roles add "${INVENIO_ADMIN_EMAIL}" admin
    log "Administrator account created for ${INVENIO_ADMIN_EMAIL}."
  else
    log "Administrator account ${INVENIO_ADMIN_EMAIL} already exists or could not be created."
  fi
fi

log "Done."

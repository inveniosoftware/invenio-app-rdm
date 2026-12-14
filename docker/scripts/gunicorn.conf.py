# SPDX-License-Identifier: MIT
"""Gunicorn settings shared by the API (backend) and UI (frontend) containers."""

import os

bind = f"0.0.0.0:{os.environ.get('PORT', '5000')}"
workers = int(os.environ.get("GUNICORN_WORKERS", "2"))
threads = int(os.environ.get("GUNICORN_THREADS", "4"))
worker_class = "gthread"
timeout = int(os.environ.get("GUNICORN_TIMEOUT", "120"))
graceful_timeout = 30
keepalive = 5
# Large file uploads are streamed by invenio-files-rest; do not buffer them.
limit_request_line = 8190
# nginx is the only client; ProxyFix (PROXYFIX_CONFIG) trusts one hop.
forwarded_allow_ips = "*"
accesslog = "-"
errorlog = "-"
loglevel = os.environ.get("LOG_LEVEL", "info").lower()

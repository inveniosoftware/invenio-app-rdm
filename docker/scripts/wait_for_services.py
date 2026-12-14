# SPDX-License-Identifier: MIT
"""Block until the platform services accept TCP connections.

Reads the same environment variables as ``backend/config/invenio.cfg``.
Set ``WAIT_FOR_SERVICES=false`` to skip, ``WAIT_TIMEOUT`` (seconds) to tune.
"""

import os
import socket
import sys
import time

SERVICES = {
    "PostgreSQL": (os.environ.get("POSTGRES_HOST", "db"), os.environ.get("POSTGRES_PORT", "5432")),
    "Redis": (os.environ.get("REDIS_HOST", "cache"), os.environ.get("REDIS_PORT", "6379")),
    "RabbitMQ": (os.environ.get("RABBITMQ_HOST", "mq"), os.environ.get("RABBITMQ_PORT", "5672")),
    "OpenSearch": (os.environ.get("OPENSEARCH_HOST", "search"), os.environ.get("OPENSEARCH_PORT", "9200")),
}


def reachable(host, port):
    try:
        with socket.create_connection((host, int(port)), timeout=2):
            return True
    except OSError:
        return False


def main():
    deadline = time.monotonic() + int(os.environ.get("WAIT_TIMEOUT", "180"))
    pending = dict(SERVICES)
    while pending:
        for name, (host, port) in list(pending.items()):
            if reachable(host, port):
                print(f"[wait] {name} is reachable at {host}:{port}", flush=True)
                del pending[name]
        if not pending:
            return 0
        if time.monotonic() > deadline:
            names = ", ".join(f"{n} ({h}:{p})" for n, (h, p) in pending.items())
            print(f"[wait] timed out waiting for: {names}", file=sys.stderr, flush=True)
            return 1
        time.sleep(2)
    return 0


if __name__ == "__main__":
    sys.exit(main())

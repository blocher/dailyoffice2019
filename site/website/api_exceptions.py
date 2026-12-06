"""REST framework exception handler.

When every connection in a worker's database pool is busy, psycopg_pool waits
``DB_POOL_TIMEOUT`` seconds and then raises ``PoolTimeout``, which Django
re-raises as ``django.db.OperationalError``. Left alone, that is an unhandled
500 for every request in the burst, and each one is a separate BugSnag event.

The database is not down; the worker is momentarily saturated. So the API
answers 503 with ``Retry-After`` (the app falls back to its stored copy on any
5xx, other clients and proxies read 503 as "try again", and the edge cache
stores only 200s). Each request is still reported, at warning severity, so pool
pressure stays visible in BugSnag without counting as an unhandled crash. Every other
database error is left to the default handling.
"""

import logging

from django.db import OperationalError
from rest_framework.response import Response
from rest_framework.views import exception_handler as default_exception_handler

logger = logging.getLogger(__name__)

RETRY_AFTER_SECONDS = 5

try:
    from psycopg_pool import PoolTimeout
except ImportError:  # pragma: no cover - the pool is optional (DB_POOL=False)
    PoolTimeout = None


def is_pool_timeout(exc):
    """True when ``exc`` is Django's wrapper around a psycopg_pool timeout."""
    if not isinstance(exc, OperationalError):
        return False
    cause = exc.__cause__
    if PoolTimeout is not None and isinstance(cause, PoolTimeout):
        return True
    return "couldn't get a connection after" in str(exc)


def _report(exc, context):
    try:
        import bugsnag

        request = context.get("request")
        bugsnag.notify(
            exc,
            severity="warning",
            context=getattr(getattr(request, "resolver_match", None), "url_name", None),
            metadata={"database": {"handled_as": "503 Retry-After"}},
        )
    except Exception:  # Reporting must never turn a 503 back into a 500.
        logger.debug("Could not report a database pool timeout to BugSnag", exc_info=True)


def api_exception_handler(exc, context):
    if is_pool_timeout(exc):
        logger.warning("Database pool exhausted; answering 503: %s", exc)
        _report(exc, context)
        response = Response(
            {"detail": "The server is busy. Please try again in a few seconds."},
            status=503,
        )
        response["Retry-After"] = str(RETRY_AFTER_SECONDS)
        response["Cache-Control"] = "no-store"
        return response
    return default_exception_handler(exc, context)

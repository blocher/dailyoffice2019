from unittest import mock

import psycopg
from django.db import OperationalError
from psycopg.errors import AdminShutdown
from django.test import SimpleTestCase
from psycopg_pool import PoolTimeout
from rest_framework.test import APIRequestFactory
from rest_framework.views import APIView

from website.api_exceptions import is_connection_lost, is_pool_timeout


def wrapped(cause):
    """``cause`` as Django raises it: an OperationalError chained from psycopg."""
    try:
        try:
            raise cause
        except Exception as inner:
            raise OperationalError(*inner.args) from inner
    except OperationalError as outer:
        return outer


def pool_timeout():
    """The error Django raises when psycopg_pool gives up waiting."""
    try:
        try:
            raise PoolTimeout("couldn't get a connection after 10.00 sec")
        except PoolTimeout as cause:
            raise OperationalError(*cause.args) from cause
    except OperationalError as wrapped:
        return wrapped


class RaisingView(APIView):
    authentication_classes = []
    permission_classes = []
    error = None

    def get(self, request):
        raise self.error


def call(error):
    view = RaisingView.as_view(error=error)
    return view(APIRequestFactory().get("/api/v1/office/midday_prayer/2026-12-6"))


class PoolTimeoutHandlerTests(SimpleTestCase):
    def test_pool_timeout_is_a_503_with_retry_after(self):
        with mock.patch("bugsnag.notify") as notify:
            response = call(pool_timeout())
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response["Retry-After"], "5")
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertIn("busy", response.data["detail"])
        notify.assert_called_once()
        self.assertEqual(notify.call_args.kwargs["severity"], "warning")

    def test_reporting_failure_still_answers_503(self):
        with mock.patch("bugsnag.notify", side_effect=RuntimeError("offline")):
            self.assertEqual(call(pool_timeout()).status_code, 503)

    def test_other_database_errors_are_not_swallowed(self):
        with self.assertRaises(OperationalError):
            call(OperationalError("deadlock detected"))

    def test_api_exceptions_keep_default_handling(self):
        from rest_framework.exceptions import NotFound

        self.assertEqual(call(NotFound()).status_code, 404)

    def test_detection(self):
        self.assertTrue(is_pool_timeout(pool_timeout()))
        self.assertTrue(is_pool_timeout(OperationalError("couldn't get a connection after 10.00 sec")))
        self.assertFalse(is_pool_timeout(OperationalError("deadlock detected")))
        self.assertFalse(is_pool_timeout(ValueError("couldn't get a connection after 10.00 sec")))


class ConnectionLostHandlerTests(SimpleTestCase):
    """A Postgres restart mid-request (BugSnag 6b19431978fc3d879074472c, 6b19431d36cc144357288e47)."""

    def test_admin_shutdown_is_a_503_with_retry_after(self):
        error = wrapped(AdminShutdown("terminating connection due to administrator command"))
        with mock.patch("bugsnag.notify") as notify:
            response = call(error)
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response["Retry-After"], "5")
        self.assertEqual(response["Cache-Control"], "no-store")
        self.assertIn("restarting", response.data["detail"])
        notify.assert_called_once()
        self.assertEqual(notify.call_args.kwargs["severity"], "warning")

    def test_closed_connection_is_a_503(self):
        with mock.patch("bugsnag.notify"):
            response = call(wrapped(psycopg.OperationalError("the connection is closed")))
        self.assertEqual(response.status_code, 503)

    def test_reporting_failure_still_answers_503(self):
        error = wrapped(AdminShutdown("terminating connection due to administrator command"))
        with mock.patch("bugsnag.notify", side_effect=RuntimeError("offline")):
            self.assertEqual(call(error).status_code, 503)

    def test_detection(self):
        self.assertTrue(is_connection_lost(wrapped(AdminShutdown("anything"))))
        self.assertTrue(is_connection_lost(OperationalError("the connection is closed")))
        self.assertTrue(is_connection_lost(OperationalError("server closed the connection unexpectedly")))
        self.assertFalse(is_connection_lost(OperationalError("deadlock detected")))
        self.assertFalse(is_connection_lost(ValueError("the connection is closed")))
        self.assertFalse(is_connection_lost(pool_timeout()))

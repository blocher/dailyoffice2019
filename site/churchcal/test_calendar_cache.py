from unittest.mock import Mock, patch

from django.test import SimpleTestCase, override_settings
from pymemcache.exceptions import MemcacheError

from churchcal import calculations
from churchcal.api import views as api_views


@override_settings(USE_CALENDAR_CACHE=True)
class CalendarCacheFailureTests(SimpleTestCase):
    def test_connection_reset_computes_the_calendar_without_retrying_cache(self):
        for error in (ConnectionResetError("reset"), TimeoutError("timeout"), MemcacheError("unavailable")):
            with self.subTest(error=type(error).__name__):
                calendar = Mock()
                with (
                    patch.object(calculations, "cache") as cache,
                    patch.object(calculations, "ChurchYear", return_value=calendar) as church_year,
                    patch("logging.Logger.warning") as warning,
                ):
                    cache.get.side_effect = error
                    self.assertIs(calculations.get_church_year("2026-10-05"), calendar)
                    church_year.assert_called_once_with(2025)
                    cache.set.assert_not_called()
                    warning.assert_called_once()

    def test_cache_hit_does_not_recompute_calendar(self):
        calendar = Mock()
        with patch.object(calculations, "cache") as cache, patch.object(calculations, "ChurchYear") as church_year:
            cache.get.return_value = calendar
            self.assertIs(calculations.get_church_year("2026-10-05"), calendar)
            cache.get.assert_called_once_with("2025")
            church_year.assert_not_called()
            cache.set.assert_not_called()

    def test_cache_miss_survives_failed_write(self):
        calendar = Mock()
        with (
            patch.object(calculations, "cache") as cache,
            patch.object(calculations, "ChurchYear", return_value=calendar),
            patch("logging.Logger.warning") as warning,
        ):
            cache.get.return_value = None
            cache.set.side_effect = ConnectionResetError("reset")
            self.assertIs(calculations.get_church_year("2026-10-05"), calendar)
            cache.set.assert_called_once_with("2025", calendar, 60 * 60 * 12)
            warning.assert_called_once()

    @override_settings(USE_CALENDAR_CACHE=False)
    def test_disabled_cache_is_neither_read_nor_written(self):
        with patch.object(calculations, "cache") as cache, patch.object(calculations, "ChurchYear") as church_year:
            self.assertIs(calculations.get_church_year("2026-10-05"), church_year.return_value)
            cache.get.assert_not_called()
            cache.set.assert_not_called()

    def test_calendar_calculation_errors_are_not_hidden(self):
        with patch.object(calculations, "cache") as cache, patch.object(calculations, "ChurchYear") as church_year:
            cache.get.return_value = None
            church_year.side_effect = ValueError("invalid calendar data")
            with self.assertRaisesMessage(ValueError, "invalid calendar data"):
                calculations.get_church_year("2026-10-05")
            cache.set.assert_not_called()


class CalendarYearRangeTests(SimpleTestCase):
    """BugSnag 6b123de18f6b33f6cc76256f: /api/v1/calendar/0202-05-14 built a church
    year whose "%Y-%m-%d" keys ("201-11-29") strptime cannot parse, so it 500'd."""

    def test_unsupported_years_are_not_found(self):
        for url in (
            "/api/v1/calendar/0202-05-14",
            "/api/v1/calendar/202-5",
            "/api/v1/calendar/202",
            "/api/v1/calendar/1582-12-25",
            "/api/v1/calendar/9999-12-25",
        ):
            with self.subTest(url=url), patch.object(api_views, "ChurchYear") as church_year:
                with patch.object(api_views, "get_calendar_date") as get_calendar_date:
                    self.assertEqual(self.client.get(url).status_code, 404)
                    get_calendar_date.assert_not_called()
                church_year.assert_not_called()

    def test_supported_year_bounds(self):
        self.assertFalse(api_views.calendar_year_supported(1582))
        self.assertTrue(api_views.calendar_year_supported(1583))
        self.assertTrue(api_views.calendar_year_supported(2026))
        self.assertTrue(api_views.calendar_year_supported(9998))
        self.assertFalse(api_views.calendar_year_supported(9999))

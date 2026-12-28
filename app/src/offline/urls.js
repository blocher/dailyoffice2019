/*
  API addresses shared by the pages and the sync engine
  =====================================================
  The sync engine downloads exactly what a page would ask for, so both build
  their addresses here.
*/

import { isoDate } from './keys';

export function apiUrl(path) {
  return `${import.meta.env.VITE_API_URL || '/'}api/v1/${path}`;
}

// The API's date form: 2026-11-2 (no padding).
export function apiDate(date) {
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

export function withDefaultTranslation(settings) {
  const copy = { ...(settings || {}) };
  if (!copy.bible_translation) copy.bible_translation = 'esv';
  return copy;
}

export function settingsQuery(settings) {
  return Object.keys(settings)
    .map((key) => key + '=' + settings[key])
    .join('&');
}

const OFFICE_COLLECT_NAMES = {
  morning_prayer: 'Morning Prayer',
  midday_prayer: 'Midday Prayer',
  evening_prayer: 'Evening Prayer',
  compline: 'Compline',
};

// Extra collects chosen for one daily office, as the API takes them.
export function extraCollectsFor(serviceType, office, extraCollects) {
  if (serviceType !== 'office' || !extraCollects) return '';
  const list = extraCollects[OFFICE_COLLECT_NAMES[office]];
  return Array.isArray(list) ? list.join(',') : '';
}

// The dates in `alternates` (helpers/feastChoice.js) that bear on these days: a
// feast not kept moves to the days after, one moved to Monday leaves the Sunday,
// and its eve is the day before that.
export function alternatesNear(alternates, first, last = first) {
  const from = new Date(first);
  from.setDate(from.getDate() - 7);
  const to = new Date(last);
  to.setDate(to.getDate() + 2);
  const iso = (d) => isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  return (alternates || []).filter((d) => d >= iso(from) && d <= iso(to));
}

function alternatesQuery(separator, alternates, first, last) {
  const dates = alternatesNear(alternates, first, last);
  return dates.length ? `${separator}alternates=${dates.join(',')}` : '';
}

export function officeUrl({
  serviceType,
  office,
  date,
  settings,
  extraCollects,
  alternates,
}) {
  return (
    apiUrl(`${serviceType}/${office}/`) +
    apiDate(date) +
    '?' +
    settingsQuery(withDefaultTranslation(settings)) +
    '&extra_collects=' +
    extraCollectsFor(serviceType, office, extraCollects) +
    alternatesQuery('&', alternates, date)
  );
}

export function readingsUrl({
  date,
  translation,
  psalms,
  style,
  settings,
  alternates,
}) {
  return (
    apiUrl(`readings/${apiDate(date)}`) +
    `?translation=${translation}&psalms=${psalms}&style=${style}&` +
    settingsQuery(settings || {}) +
    alternatesQuery('&', alternates, date)
  );
}

export function dayUrl(date, alternates) {
  return (
    apiUrl(`calendar/${apiDate(date)}`) + alternatesQuery('?', alternates, date)
  );
}

export function monthUrl(year, month, alternates) {
  const first = new Date(year, month - 1, 1);
  const last = new Date(year, month, 0);
  return (
    apiUrl(`calendar/${year}-${month}`) +
    alternatesQuery('?', alternates, first, last)
  );
}

export const DAILY_OFFICES = [
  'morning_prayer',
  'midday_prayer',
  'evening_prayer',
  'compline',
];

export const FAMILY_OFFICES = [
  'morning_prayer',
  'midday_prayer',
  'early_evening_prayer',
  'close_of_day_prayer',
];

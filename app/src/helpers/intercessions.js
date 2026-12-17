/*
  My intercessions
  ================
  A personal list of people and needs to pray for, shown in the
  Intercessions, Thanksgivings, and Praise of Morning and Evening Prayer (and
  the intercessions of Family Prayer). Requested in issues #25 and #281.

  The list is kept on this device only (localStorage), never sent to the
  server. Each item has a name, an optional note, and the days of the week to
  pray for it (none means every day). An item can be marked answered, which
  takes it out of the office and keeps it, with the date, under Answered.
  The check marks made while praying are kept for the day and start fresh the
  next.

  Storage can be blocked (private modes, some embedded views); then the list
  lasts for the page view only, and `available` is false so the page can say so.
*/
import { reactive } from 'vue';

export const STORAGE_KEY = 'myIntercessions';
export const PRAYED_KEY = 'myIntercessionsPrayed';
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

function storage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage || null;
  } catch {
    return null;
  }
}

function read(key, fallback) {
  const store = storage();
  if (!store) return fallback;
  try {
    const value = store.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch {
    return fallback;
  }
}

function write(key, value) {
  const store = storage();
  if (!store) return false;
  try {
    store.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** A local date as YYYY-MM-DD (not toISOString, which is UTC). */
export function dayKey(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function newId() {
  return `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

/** An item with every field, from anything stored or pasted in. */
export function normalizeItem(item) {
  const days = Array.isArray(item?.days)
    ? [...new Set(item.days.map(Number))]
        .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
        .sort()
    : [];
  return {
    id: typeof item?.id === 'string' && item.id ? item.id : newId(),
    name: String(item?.name || '')
      .trim()
      .slice(0, 120),
    note: String(item?.note || '')
      .trim()
      .slice(0, 1000),
    days: days.length === 7 ? [] : days,
    answered:
      typeof item?.answered === 'string' && item.answered
        ? item.answered
        : null,
    added: typeof item?.added === 'string' ? item.added : dayKey(),
  };
}

/** The list as stored: { show, items }. */
export function normalizeList(value) {
  const items = Array.isArray(value?.items) ? value.items : [];
  return {
    show: value?.show !== false,
    items: items.map(normalizeItem).filter((item) => item.name),
  };
}

/** The items to pray for on `date`: not answered, and due that weekday. */
export function dueOn(items, date) {
  const weekday = date.getDay();
  return items.filter(
    (item) =>
      !item.answered && (!item.days.length || item.days.includes(weekday))
  );
}

/** "Every day", "Sundays", "Mondays, Wednesdays and Fridays", "Weekdays". */
export function describeDays(days) {
  if (!days.length) return 'Every day';
  const key = days.join('');
  if (key === '12345') return 'Weekdays';
  if (key === '06') return 'Weekends';
  const names = days.map((d) => `${WEEKDAY_NAMES[d]}s`);
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/*
  One shared, reactive copy of the list for the whole app: the office and the
  list page see the same items, and changes are saved as they are made.
*/
export const intercessions = reactive({
  ...normalizeList(read(STORAGE_KEY, null)),
  // Ticks by office day: { 'YYYY-MM-DD': [ids] }.
  prayedDays: {},
  available: storage() !== null,
});

// Ticks are kept by day ({ days: { 'YYYY-MM-DD': [ids] } }) for the last
// week of office days, so moving between days keeps each day's ticks.
const PRAYED_DAYS_KEPT = 7;

function readPrayedDays() {
  const stored = read(PRAYED_KEY, null);
  if (stored?.days && typeof stored.days === 'object') return stored.days;
  // The first version kept one day: { day, ids }.
  if (typeof stored?.day === 'string' && Array.isArray(stored.ids)) {
    return { [stored.day]: stored.ids };
  }
  return {};
}

function loadPrayed() {
  intercessions.prayedDays = readPrayedDays();
}

function save() {
  intercessions.available = write(STORAGE_KEY, {
    show: intercessions.show,
    items: intercessions.items,
  });
}

export function reloadIntercessions() {
  Object.assign(intercessions, normalizeList(read(STORAGE_KEY, null)));
  loadPrayed();
}

export function setShowInOffice(show) {
  intercessions.show = !!show;
  save();
}

export function addIntercession(fields) {
  const item = normalizeItem({ ...fields, id: null, answered: null });
  if (!item.name) return null;
  intercessions.items.push(item);
  save();
  return item;
}

export function updateIntercession(id, fields) {
  const index = intercessions.items.findIndex((item) => item.id === id);
  if (index < 0) return null;
  const item = normalizeItem({ ...intercessions.items[index], ...fields, id });
  if (!item.name) return null;
  intercessions.items.splice(index, 1, item);
  save();
  return item;
}

export function removeIntercession(id) {
  intercessions.items = intercessions.items.filter((item) => item.id !== id);
  save();
}

export function moveIntercession(id, step) {
  const items = [...intercessions.items];
  const from = items.findIndex((item) => item.id === id);
  const to = from + step;
  if (from < 0 || to < 0 || to >= items.length) return;
  const [item] = items.splice(from, 1);
  items.splice(to, 0, item);
  intercessions.items = items;
  save();
}

export function markAnswered(id, date = new Date()) {
  return updateIntercession(id, { answered: dayKey(date) });
}

export function restoreIntercession(id) {
  return updateIntercession(id, { answered: null });
}

/** Tick or untick an item for an office day's prayers (default today). */
export function togglePrayed(id, date = new Date()) {
  const key = dayKey(date);
  const ids = intercessions.prayedDays[key] || [];
  const days = {
    ...intercessions.prayedDays,
    [key]: ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
  };
  const kept = Object.keys(days)
    .filter((day) => Array.isArray(days[day]) && days[day].length)
    .sort()
    .slice(-PRAYED_DAYS_KEPT);
  intercessions.prayedDays = Object.fromEntries(
    kept.map((day) => [day, days[day]])
  );
  write(PRAYED_KEY, { days: intercessions.prayedDays });
}

export function isPrayed(id, date = new Date()) {
  const ids = intercessions.prayedDays[dayKey(date)];
  return Array.isArray(ids) && ids.includes(id);
}

/** The list as text to copy to another device. */
export function exportIntercessions() {
  return JSON.stringify(
    {
      myIntercessions: 1,
      show: intercessions.show,
      items: intercessions.items,
    },
    null,
    1
  );
}

/**
 * Add the items from exported text, skipping ones already here (same id).
 * Returns the number added, or throws if the text isn't an exported list.
 */
export function importIntercessions(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That isn't a copied list.");
  }
  if (!parsed || !Array.isArray(parsed.items)) {
    throw new Error("That isn't a copied list.");
  }
  const incoming = normalizeList(parsed).items;
  const have = new Set(intercessions.items.map((item) => item.id));
  const added = incoming.filter((item) => !have.has(item.id));
  intercessions.items = [...intercessions.items, ...added];
  save();
  return added.length;
}

loadPrayed();

// Keep other open tabs in step.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === PRAYED_KEY) {
      reloadIntercessions();
    }
  });
}

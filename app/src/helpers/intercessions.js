/*
  My intercessions
  ================
  A personal list of people and needs to pray for, shown in the
  Intercessions, Thanksgivings, and Praise of Morning and Evening Prayer,
  after the collects of Midday Prayer and Compline, and in the intercessions
  of Family Prayer (see OfficeLines.vue). Requested in issues #25 and #281.

  The list is kept on this device only (localStorage), never sent to the
  server. Each item has a name, an optional note, the days of the week to pray
  for it (none means every day), the offices to pray for it in (none means
  every office), an optional last day to pray for it (`expires`: after that
  day it leaves the office and is kept under Ended), and an optional answer:
  how the prayer has been answered. An item can be marked answered, which
  takes it out of the office and keeps it, with the date, under Answered.

  Storage can be blocked (private modes, some embedded views); then the list
  lasts for the page view only, and `available` is false so the page can say so.
*/
import { reactive } from 'vue';

export const STORAGE_KEY = 'myIntercessions';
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

/*
  The offices a list item can be shown in. A key is the office's route,
  `<serviceType>/<office>`, as Office.vue builds it.
*/
export const OFFICES = [
  { key: 'office/morning_prayer', label: 'Morning Prayer', group: 'daily' },
  { key: 'office/midday_prayer', label: 'Midday Prayer', group: 'daily' },
  { key: 'office/evening_prayer', label: 'Evening Prayer', group: 'daily' },
  { key: 'office/compline', label: 'Compline', group: 'daily' },
  {
    key: 'family/morning_prayer',
    label: 'In the Morning',
    name: 'Family Prayer in the Morning',
    group: 'family',
  },
  {
    key: 'family/midday_prayer',
    label: 'At Midday',
    name: 'Family Prayer at Midday',
    group: 'family',
  },
  {
    key: 'family/early_evening_prayer',
    label: 'In the Early Evening',
    name: 'Family Prayer in the Early Evening',
    group: 'family',
  },
  {
    key: 'family/close_of_day_prayer',
    label: 'At the Close of Day',
    name: 'Family Prayer at the Close of Day',
    group: 'family',
  },
];
const OFFICE_KEYS = OFFICES.map((office) => office.key);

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

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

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
  // Kept in the order of OFFICES; every office is the same as none.
  const offices = Array.isArray(item?.offices)
    ? OFFICE_KEYS.filter((key) => item.offices.includes(key))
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
    offices: offices.length === OFFICE_KEYS.length ? [] : offices,
    answer: String(item?.answer || '')
      .trim()
      .slice(0, 2000),
    answered:
      typeof item?.answered === 'string' && item.answered
        ? item.answered
        : null,
    added: typeof item?.added === 'string' ? item.added : dayKey(),
    expires:
      typeof item?.expires === 'string' && DAY_KEY.test(item.expires)
        ? item.expires
        : null,
  };
}

/** Whether `item`'s last day to pray for it is before `date`. */
export function isExpired(item, date = new Date()) {
  return !!item.expires && item.expires < dayKey(date);
}

/** The list as stored: { show, items }. */
export function normalizeList(value) {
  const items = Array.isArray(value?.items) ? value.items : [];
  return {
    show: value?.show !== false,
    items: items.map(normalizeItem).filter((item) => item.name),
  };
}

/**
 * The items to pray for on `date`: not answered, not past their last day, due
 * that weekday, and, when
 * `office` (a key from OFFICES) is given, chosen for that office.
 */
export function dueOn(items, date, office = null) {
  const weekday = date.getDay();
  return items.filter(
    (item) =>
      !item.answered &&
      !isExpired(item, date) &&
      (!item.days.length || item.days.includes(weekday)) &&
      (!office || !item.offices.length || item.offices.includes(office))
  );
}

/** "Every office", "Morning and Evening Prayer", "Compline and Family Prayer at Midday". */
export function describeOffices(offices) {
  if (!offices.length) return 'Every office';
  const chosen = OFFICES.filter((office) => offices.includes(office.key));
  const daily = chosen.filter((o) => o.group === 'daily').map((o) => o.label);
  const family = chosen.filter((o) => o.group === 'family');
  const names = [];
  // "Morning and Evening Prayer" rather than "Morning Prayer and Evening Prayer".
  const prayers = daily.filter((label) => label.endsWith(' Prayer'));
  if (prayers.length > 1) {
    const short = prayers.map((label) => label.replace(/ Prayer$/, ''));
    names.push(
      `${short.slice(0, -1).join(', ')} and ${short[short.length - 1]} Prayer`
    );
  } else {
    names.push(...prayers);
  }
  names.push(...daily.filter((label) => !label.endsWith(' Prayer')));
  if (family.length === 4) {
    names.push('Family Prayer');
  } else {
    names.push(...family.map((o) => o.name));
  }
  if (names.length === 1) return names[0];
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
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
  available: storage() !== null,
});

function save() {
  intercessions.available = write(STORAGE_KEY, {
    show: intercessions.show,
    items: intercessions.items,
  });
}

export function reloadIntercessions() {
  Object.assign(intercessions, normalizeList(read(STORAGE_KEY, null)));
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

/** Back into the office: no longer answered, and no longer past its last day. */
export function restoreIntercession(id, date = new Date()) {
  const item = intercessions.items.find((i) => i.id === id);
  if (!item) return null;
  return updateIntercession(id, {
    answered: null,
    expires: isExpired(item, date) ? null : item.expires,
  });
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

// Keep other open tabs in step.
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY) {
      reloadIntercessions();
    }
  });
}

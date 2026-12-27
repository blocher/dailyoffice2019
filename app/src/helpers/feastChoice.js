/*
  Which feast to keep on a day that has two
  =========================================
  When a holy day falls on a Sunday, or is moved onto another holy day or an
  optional commemoration, the API offers both (a day's feast_choices), first the
  one kept by default: on a Sunday, the holy day. The dates on which the reader
  keeps the other one are remembered on the device and sent with every request
  they bear on (offline/urls.js), as the choice also decides what is moved to
  the days after: John kept on Sunday is not transferred to Monday. On Monday he
  is offered again: chosen there, he leaves the Sunday to be kept.
*/
import { DynamicStorage } from '@/helpers/storage';
import { requestSync } from '@/offline/sync';
import { isoDate } from '@/offline/keys';
import { toast } from '@/ui/feedback';

// Not 'keptAlternates', the first name: a date saved there on a Sunday meant
// the holy day, which is now the one kept unless the reader chooses otherwise.
const KEY = 'keptOtherFeasts';

export async function keptAlternates() {
  try {
    const dates = JSON.parse((await DynamicStorage.getItem(KEY)) || '[]');
    return Array.isArray(dates) ? dates : [];
  } catch {
    return [];
  }
}

export async function keepFeast(date, feast) {
  const iso = (d) => isoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  const day = iso(date);
  // A choice for Sunday takes the place of one to move its feast to Monday.
  const monday =
    date.getDay() === 0 &&
    iso(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1));
  const dates = (await keptAlternates()).filter(
    (kept) => kept !== day && kept !== monday
  );
  if (feast === 'alternate') dates.push(day);
  await DynamicStorage.setItem(KEY, JSON.stringify(dates.sort()));
  requestSync('settings');
}

/*
  Loads what buildUrl(alternates) addresses. When it can't be had with the
  reader's choices (offline, before they are downloaded), the calendar's own.
*/
export async function getKept(http, buildUrl) {
  const url = buildUrl(await keptAlternates());
  try {
    return { url, response: await http.get(url) };
  } catch (error) {
    const own = buildUrl([]);
    if (own === url) throw error;
    const response = await http.get(own);
    toast.warning("Your choice of feast couldn't be loaded.");
    return { url: own, response };
  }
}

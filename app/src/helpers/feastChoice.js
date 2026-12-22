/*
  Which feast to keep on a day that has two
  =========================================
  When a holy day falls on a Sunday, or is moved onto another holy day, the API
  offers both (feast_choices). The reader's choice holds for that date in every
  office until the tab is closed; other days keep the calendar's own feast.
*/
import { SessionStore } from '@/helpers/sessionStore';
import { apiDate } from '@/offline/urls';

const key = (date) => `feastChoice:${apiDate(date)}`;

export function chosenFeast(date) {
  return SessionStore.getItem(key(date)) === 'alternate'
    ? 'alternate'
    : 'primary';
}

export function rememberFeast(date, feast) {
  if (feast === 'alternate') SessionStore.setItem(key(date), feast);
  else SessionStore.removeItem(key(date));
}

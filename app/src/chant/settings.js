import { ref } from 'vue';
export const role = ref('off');
try {
  const saved = window.localStorage.getItem('officeChantRole');
  if (['leader', 'book'].includes(saved)) role.value = saved;
} catch {
  /* Storage may be disabled. */
}
export function choose(value) {
  role.value = value;
  try {
    window.localStorage.setItem('officeChantRole', value);
  } catch {
    /* Session only. */
  }
}
import { reactive, watch } from 'vue';
import { books, choices, psalmModes, songs } from './repertoire';
export const musicPrefs = reactive({
  book: 'mixed',
  overrides: {},
  gregorian: false,
  mode: 'auto',
  singalong: true,
});
try {
  const pref = JSON.parse(
    window.localStorage.getItem('office-music-v1') || '{}'
  );
  if (Object.hasOwn(books, pref.book)) musicPrefs.book = pref.book;
  musicPrefs.gregorian = pref.gregorian === true;
  if (psalmModes.includes(pref.mode)) musicPrefs.mode = pref.mode;
  if (pref.singalong === false) musicPrefs.singalong = false;
  for (const [id, v] of Object.entries(pref.overrides || {}))
    if (songs.some(([, key]) => key === id) && choices(id).includes(v))
      musicPrefs.overrides[id] = v;
} catch {
  /* Storage may be unavailable. */
}
watch(musicPrefs, (p) => {
  try {
    window.localStorage.setItem('office-music-v1', JSON.stringify(p));
  } catch {
    /* Storage may be unavailable. */
  }
});

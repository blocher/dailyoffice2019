import { shallowRef } from 'vue';
export const transpose = shallowRef(0);
try {
  const n = Number(window.localStorage.getItem('chantSemitones'));
  if (Number.isInteger(n) && Math.abs(n) <= 12) transpose.value = n;
} catch {
  /* Storage may be unavailable. */
}
export function changePitch(n) {
  if (!Number.isInteger(n) || Math.abs(n) > 12) return;
  transpose.value = n;
  try {
    window.localStorage.setItem('chantSemitones', String(n));
  } catch {
    /* Storage may be unavailable. */
  }
}

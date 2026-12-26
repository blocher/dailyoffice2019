/*
  The calendar API's month answer ({ date, season: { name } } a day) for the
  church years 2025–26 to 2027–28, for the e-book tests.
*/
const BOUNDARIES = [
  ['2025-11-30', 'Advent'],
  ['2025-12-25', 'Christmastide'],
  ['2026-01-06', 'Epiphanytide'],
  ['2026-02-18', 'Lent'],
  ['2026-03-29', 'Holy Week'],
  ['2026-04-05', 'Eastertide'],
  ['2026-05-25', 'Season After Pentecost'],
  ['2026-11-29', 'Advent'],
  ['2026-12-25', 'Christmastide'],
  ['2027-01-06', 'Epiphanytide'],
  ['2027-02-10', 'Lent'],
  ['2027-03-21', 'Holy Week'],
  ['2027-03-28', 'Eastertide'],
  ['2027-05-17', 'Season After Pentecost'],
  ['2027-11-28', 'Advent'],
  ['2027-12-25', 'Christmastide'],
  ['2028-01-06', 'Epiphanytide'],
  ['2028-03-01', 'Lent'],
];

function pad(n) {
  return String(n).padStart(2, '0');
}

export async function calendarMonth(year, month) {
  const count = new Date(year, month, 0).getDate();
  return Array.from({ length: count }, (_, i) => {
    const date = `${year}-${pad(month)}-${pad(i + 1)}`;
    const season = BOUNDARIES.filter(([start]) => start <= date).pop();
    return {
      date,
      season: { name: season ? season[1] : 'Season After Pentecost' },
    };
  });
}

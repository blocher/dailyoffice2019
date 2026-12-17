// @vitest-environment jsdom

import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MyIntercessions from '@/components/MyIntercessions.vue';
import OfficeLines from '@/components/OfficeLines.vue';
import {
  PRAYED_KEY,
  STORAGE_KEY,
  addIntercession,
  dayKey,
  describeDays,
  dueOn,
  exportIntercessions,
  importIntercessions,
  intercessions,
  isPrayed,
  markAnswered,
  moveIntercession,
  normalizeItem,
  reloadIntercessions,
  removeIntercession,
  restoreIntercession,
  setShowInOffice,
  togglePrayed,
  updateIntercession,
} from '@/helpers/intercessions';
import UiKit from '@/ui';
import IntercessionsPage from '@/views/Intercessions.vue';

vi.mock('@/ui/feedback', () => ({
  confirm: vi.fn(() => Promise.resolve(true)),
  toast: Object.assign(vi.fn(), {
    info: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
  }),
}));

const MONDAY = new Date(2026, 11, 14);
const WEDNESDAY = new Date(2026, 11, 16);

beforeEach(() => {
  window.localStorage.clear();
  reloadIntercessions();
});

describe('the list', () => {
  it('is saved on this device as it changes', () => {
    const mom = addIntercession({ name: '  Mom ', note: 'her surgery' });
    expect(mom.name).toBe('Mom');
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
    expect(saved.items.map((i) => i.name)).toEqual(['Mom']);
    expect(saved.show).toBe(true);

    updateIntercession(mom.id, { note: 'recovery' });
    expect(intercessions.items[0].note).toBe('recovery');
    // A new page load reads the same list.
    intercessions.items = [];
    reloadIntercessions();
    expect(intercessions.items[0].note).toBe('recovery');
  });

  it('ignores items without a name', () => {
    expect(addIntercession({ name: '   ' })).toBeNull();
    expect(intercessions.items).toEqual([]);
  });

  it('shows each item on its days, or every day', () => {
    addIntercession({ name: 'Mom' });
    addIntercession({ name: 'Our parish', days: [0, 3] });
    addIntercession({ name: 'Missionaries', days: [1, 3, 5] });
    const names = (date) => dueOn(intercessions.items, date).map((i) => i.name);
    expect(names(MONDAY)).toEqual(['Mom', 'Missionaries']);
    expect(names(WEDNESDAY)).toEqual(['Mom', 'Our parish', 'Missionaries']);
  });

  it('keeps answered prayers out of the office until prayed again', () => {
    const job = addIntercession({ name: 'Sam, looking for work' });
    markAnswered(job.id, WEDNESDAY);
    expect(intercessions.items[0].answered).toBe('2026-12-16');
    expect(dueOn(intercessions.items, WEDNESDAY)).toEqual([]);
    restoreIntercession(job.id);
    expect(dueOn(intercessions.items, WEDNESDAY)).toHaveLength(1);
  });

  it('reorders and removes', () => {
    const a = addIntercession({ name: 'A' });
    addIntercession({ name: 'B' });
    moveIntercession(a.id, 1);
    expect(intercessions.items.map((i) => i.name)).toEqual(['B', 'A']);
    moveIntercession(a.id, 1); // already last
    expect(intercessions.items.map((i) => i.name)).toEqual(['B', 'A']);
    removeIntercession(a.id);
    expect(intercessions.items.map((i) => i.name)).toEqual(['B']);
  });

  it("keeps each day's ticks separately", () => {
    const mom = addIntercession({ name: 'Mom' });
    togglePrayed(mom.id, MONDAY);
    expect(isPrayed(mom.id, MONDAY)).toBe(true);
    expect(isPrayed(mom.id, WEDNESDAY)).toBe(false);
    togglePrayed(mom.id, WEDNESDAY);
    expect(JSON.parse(window.localStorage.getItem(PRAYED_KEY))).toEqual({
      days: { '2026-12-14': [mom.id], '2026-12-16': [mom.id] },
    });
    // Going back to Monday still shows Monday's tick.
    expect(isPrayed(mom.id, MONDAY)).toBe(true);
  });

  it('keeps only the last week of ticks', () => {
    const mom = addIntercession({ name: 'Mom' });
    for (let d = 1; d <= 9; d += 1) togglePrayed(mom.id, new Date(2026, 11, d));
    const { days } = JSON.parse(window.localStorage.getItem(PRAYED_KEY));
    expect(Object.keys(days)).toEqual([
      '2026-12-03',
      '2026-12-04',
      '2026-12-05',
      '2026-12-06',
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
    ]);
  });

  it('reads ticks saved by the first version', () => {
    const mom = addIntercession({ name: 'Mom' });
    window.localStorage.setItem(
      PRAYED_KEY,
      JSON.stringify({ day: '2026-12-14', ids: [mom.id] })
    );
    reloadIntercessions();
    expect(isPrayed(mom.id, WEDNESDAY)).toBe(false);
    expect(isPrayed(mom.id, MONDAY)).toBe(true);
  });

  it('describes the days in words', () => {
    expect(describeDays([])).toBe('Every day');
    expect(describeDays([1, 2, 3, 4, 5])).toBe('Weekdays');
    expect(describeDays([0, 6])).toBe('Weekends');
    expect(describeDays([0])).toBe('Sundays');
    expect(describeDays([1, 3, 5])).toBe('Mondays, Wednesdays and Fridays');
    // All seven is every day.
    expect(
      normalizeItem({ name: 'x', days: [0, 1, 2, 3, 4, 5, 6] }).days
    ).toEqual([]);
  });

  it('moves to another device by copying and pasting', () => {
    addIntercession({ name: 'Mom', days: [0] });
    const text = exportIntercessions();
    window.localStorage.clear();
    intercessions.items = [];
    expect(importIntercessions(text)).toBe(1);
    expect(intercessions.items[0]).toMatchObject({ name: 'Mom', days: [0] });
    // Pasting again adds nothing twice.
    expect(importIntercessions(text)).toBe(0);
    expect(() => importIntercessions('hello')).toThrow(
      "That isn't a copied list."
    );
  });

  it('uses local dates, not UTC', () => {
    expect(dayKey(new Date(2026, 0, 1, 23, 30))).toBe('2026-01-01');
  });
});

const mountWith = (component, props) =>
  mount(component, {
    props,
    global: { plugins: [UiKit], stubs: { RouterLink: RouterLinkStub } },
  });

describe('in the office', () => {
  const modules = [
    {
      name: 'The Prayers',
      lines: [{ line_type: 'heading', content: 'The Prayers' }],
    },
    {
      name: 'Intercessions, Thanksgivings, and Praise',
      lines: [
        {
          line_type: 'heading',
          content: 'Intercessions, Thanksgivings, and Praise',
        },
        {
          line_type: 'rubric',
          content:
            'The Officiant may invite the People to offer intercessions and thanksgivings.',
        },
      ],
    },
    {
      name: 'Final Prayers',
      lines: [{ line_type: 'heading', content: 'Final Prayers' }],
    },
  ];

  it("comes right after the office's intercessions, with the day's names", () => {
    addIntercession({ name: 'Mom', note: 'her surgery' });
    addIntercession({ name: 'Our parish', days: [0] });
    const wrapper = mountWith(OfficeLines, {
      modules,
      intercessionsDate: MONDAY,
    });
    const text = wrapper.text();
    expect(text.indexOf('Intercessions, Thanksgivings')).toBeLessThan(
      text.indexOf('My intercessions')
    );
    expect(text.indexOf('My intercessions')).toBeLessThan(
      text.indexOf('Final Prayers')
    );
    expect(text).toContain('Mom');
    expect(text).toContain('her surgery');
    expect(text).not.toContain('Our parish');
  });

  it('follows the Great Litany when the Litany replaces the intercessions', () => {
    addIntercession({ name: 'Mom' });
    const litanyModules = [
      {
        name: 'collects',
        lines: [{ line_type: 'heading', content: 'A Collect for Protection' }],
      },
      {
        name: 'litany',
        lines: [{ line_type: 'heading', content: 'The Great Litany' }],
      },
      {
        name: 'supplication',
        lines: [{ line_type: 'heading', content: 'The Supplication' }],
      },
      { name: 'end', lines: [{ line_type: 'heading', content: 'Closing' }] },
    ];
    const text = mountWith(OfficeLines, {
      modules: litanyModules,
      intercessionsDate: MONDAY,
    }).text();
    expect(text.match(/My intercessions/g)).toHaveLength(1);
    expect(text.indexOf('The Supplication')).toBeLessThan(
      text.indexOf('My intercessions')
    );
    expect(text.indexOf('My intercessions')).toBeLessThan(
      text.indexOf('Closing')
    );
  });

  it('is left out where no day is given, such as the Litany page', () => {
    addIntercession({ name: 'Mom' });
    const wrapper = mountWith(OfficeLines, { modules });
    expect(wrapper.text()).not.toContain('My intercessions');
  });

  it('ticks a name as prayed', async () => {
    addIntercession({ name: 'Mom' });
    const wrapper = mountWith(MyIntercessions, { date: new Date() });
    await wrapper.find('input[type="checkbox"]').setValue(true);
    expect(wrapper.find('li').classes()).toContain('is-prayed');
    expect(isPrayed(intercessions.items[0].id)).toBe(true);
  });

  it('invites starting a list when there is none, and hides when turned off', async () => {
    const wrapper = mountWith(MyIntercessions, { date: MONDAY });
    expect(wrapper.text()).toContain('Start a list');
    setShowInOffice(false);
    await flushPromises();
    expect(wrapper.html()).not.toContain('my-intercessions');
  });
});

describe('the list page', () => {
  it('adds a name with its days, edits it, and marks it answered', async () => {
    const wrapper = mountWith(IntercessionsPage, {});
    await wrapper.find('#intercession-name').setValue('Mom');
    await wrapper.find('#intercession-note').setValue('her surgery');
    const chip = (label) =>
      wrapper
        .findAll('.day-chip')
        .find((b) => b.attributes('aria-label') === label);
    await chip('Monday').trigger('click');
    await chip('Wednesday').trigger('click');
    await wrapper.find('form').trigger('submit');

    expect(intercessions.items[0]).toMatchObject({
      name: 'Mom',
      note: 'her surgery',
      days: [1, 3],
    });
    expect(wrapper.text()).toContain('Mondays and Wednesdays');

    await wrapper.find('[aria-label="Edit Mom"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('#intercession-name').element.value).toBe('Mom');
    await wrapper.find('#intercession-name').setValue('Mother');
    await wrapper.find('form').trigger('submit');
    expect(intercessions.items.map((i) => i.name)).toEqual(['Mother']);

    const answered = wrapper
      .findAll('button')
      .find((b) => b.text().includes('Answered'));
    await answered.trigger('click');
    expect(intercessions.items[0].answered).toBe(dayKey());
    expect(wrapper.text()).toContain('Pray again');
  });

  it('removes after confirming', async () => {
    addIntercession({ name: 'Mom' });
    const wrapper = mountWith(IntercessionsPage, {});
    await wrapper.find('[aria-label="Remove Mom"]').trigger('click');
    await flushPromises();
    expect(intercessions.items).toEqual([]);
  });
});

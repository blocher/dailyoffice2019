// @vitest-environment jsdom

import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import MyIntercessions from '@/components/MyIntercessions.vue';
import OfficeLines from '@/components/OfficeLines.vue';
import ShareSettings from '@/components/ShareSettings.vue';
import {
  STORAGE_KEY,
  addIntercession,
  dayKey,
  describeDays,
  describeOffices,
  dueOn,
  exportIntercessions,
  importIntercessions,
  intercessions,
  isExpired,
  markAnswered,
  moveIntercession,
  normalizeItem,
  reloadIntercessions,
  removeIntercession,
  restoreIntercession,
  setShowInOffice,
  updateIntercession,
} from '@/helpers/intercessions';
import { panels } from '@/helpers/panels';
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

  it('keeps an answer to the prayer', () => {
    const job = addIntercession({ name: 'Sam', answer: '  An interview  ' });
    expect(job.answer).toBe('An interview');
    markAnswered(job.id, WEDNESDAY);
    updateIntercession(job.id, { answer: 'Started work on Monday' });
    expect(intercessions.items[0]).toMatchObject({
      answer: 'Started work on Monday',
      answered: '2026-12-16',
    });
    reloadIntercessions();
    expect(intercessions.items[0].answer).toBe('Started work on Monday');
  });

  it('shows each item in its offices, or every office', () => {
    addIntercession({ name: 'Mom' });
    addIntercession({
      name: 'Our parish',
      offices: ['office/evening_prayer', 'office/morning_prayer', 'nonsense'],
    });
    addIntercession({
      name: 'The children',
      offices: ['family/close_of_day_prayer'],
    });
    expect(intercessions.items[1].offices).toEqual([
      'office/morning_prayer',
      'office/evening_prayer',
    ]);
    const names = (office) =>
      dueOn(intercessions.items, MONDAY, office).map((i) => i.name);
    expect(names('office/morning_prayer')).toEqual(['Mom', 'Our parish']);
    expect(names('office/compline')).toEqual(['Mom']);
    expect(names('family/close_of_day_prayer')).toEqual([
      'Mom',
      'The children',
    ]);
    // With no office given, every item due that day.
    expect(names(null)).toHaveLength(3);
  });

  it('describes the offices in words', () => {
    expect(describeOffices([])).toBe('Every office');
    expect(describeOffices(['office/compline'])).toBe('Compline');
    expect(
      describeOffices(['office/morning_prayer', 'office/evening_prayer'])
    ).toBe('Morning and Evening Prayer');
    expect(
      describeOffices([
        'office/midday_prayer',
        'office/compline',
        'family/midday_prayer',
      ])
    ).toBe('Midday Prayer, Compline and Family Prayer at Midday');
    expect(
      describeOffices([
        'office/morning_prayer',
        'family/morning_prayer',
        'family/midday_prayer',
        'family/early_evening_prayer',
        'family/close_of_day_prayer',
      ])
    ).toBe('Morning Prayer and Family Prayer');
  });

  it('reads lists saved before answers and offices, and treats all offices as every office', () => {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        show: true,
        items: [{ id: 'a', name: 'Mom', days: [] }],
      })
    );
    reloadIntercessions();
    expect(intercessions.items[0]).toMatchObject({ answer: '', offices: [] });
    const all = [
      'office/morning_prayer',
      'office/midday_prayer',
      'office/evening_prayer',
      'office/compline',
      'family/morning_prayer',
      'family/midday_prayer',
      'family/early_evening_prayer',
      'family/close_of_day_prayer',
    ];
    expect(normalizeItem({ name: 'x', offices: all }).offices).toEqual([]);
  });

  it('copies answers and offices to another device', () => {
    addIntercession({
      name: 'Mom',
      answer: 'Home again',
      offices: ['office/compline'],
    });
    const text = exportIntercessions();
    window.localStorage.clear();
    intercessions.items = [];
    importIntercessions(text);
    expect(intercessions.items[0]).toMatchObject({
      answer: 'Home again',
      offices: ['office/compline'],
    });
  });

  it('stops showing an item after its last day', () => {
    addIntercession({ name: 'Mom' });
    addIntercession({ name: 'Advent retreat', expires: '2026-12-14' });
    const names = (date) => dueOn(intercessions.items, date).map((i) => i.name);
    // The last day itself is still prayed.
    expect(names(MONDAY)).toEqual(['Mom', 'Advent retreat']);
    expect(names(WEDNESDAY)).toEqual(['Mom']);
    expect(isExpired(intercessions.items[1], WEDNESDAY)).toBe(true);
    expect(isExpired(intercessions.items[0], WEDNESDAY)).toBe(false);
    // Saved and copied with the rest.
    reloadIntercessions();
    expect(intercessions.items[1].expires).toBe('2026-12-14');
    expect(JSON.parse(exportIntercessions()).items[1].expires).toBe(
      '2026-12-14'
    );
  });

  it('keeps only real dates as the last day', () => {
    expect(normalizeItem({ name: 'x' }).expires).toBeNull();
    expect(normalizeItem({ name: 'x', expires: '' }).expires).toBeNull();
    expect(normalizeItem({ name: 'x', expires: 'soon' }).expires).toBeNull();
    expect(normalizeItem({ name: 'x', expires: '2027-01-06' }).expires).toBe(
      '2027-01-06'
    );
  });

  it('praying again clears a past last day, but keeps a future one', () => {
    const past = addIntercession({ name: 'A', expires: '2026-12-14' });
    const future = addIntercession({ name: 'B', expires: '2027-01-06' });
    markAnswered(future.id, MONDAY);
    restoreIntercession(past.id, WEDNESDAY);
    restoreIntercession(future.id, WEDNESDAY);
    expect(intercessions.items.map((i) => i.expires)).toEqual([
      null,
      '2027-01-06',
    ]);
    expect(dueOn(intercessions.items, WEDNESDAY)).toHaveLength(2);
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
        { line_type: 'rubric', content: 'A hymn or anthem may be sung.' },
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
    // Right after the invitation to offer intercessions, before the hymn.
    expect(text.indexOf('may invite the People')).toBeLessThan(
      text.indexOf('My intercessions')
    );
    expect(text.indexOf('My intercessions')).toBeLessThan(
      text.indexOf('A hymn or anthem may be sung.')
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

  // The Litany's own ending, in the same section, as the API sends it.
  const rubric = (content) => ({ line_type: 'rubric', content });
  const leader = (content) => ({ line_type: 'leader', content });
  const amen = { line_type: 'congregation', content: 'Amen.' };
  const speaker = { line_type: 'speaker', content: 'For the audio only' };
  const chrysostom = leader('Almighty God, you have given us grace');
  const grace = leader('The grace of our Lord Jesus Christ');
  const supplicationEnds = rubric(
    'The Supplication may end here, or may conclude with the prayer of St. John Chrysostom and the Grace.'
  );
  const litanyEnds = rubric(
    'The Officiant may add other prayers, and may end the Litany, saying'
  );
  const chrysostomHeading = {
    line_type: 'heading',
    content: 'A Prayer of St. John Chrysostom',
  };
  it.each([
    [
      'the Supplication, Chrysostom and the Grace',
      [supplicationEnds, chrysostom, amen, grace, amen],
      ['The Supplication may end here', 'you have given us grace', 'The grace'],
    ],
    [
      'the Litany, Chrysostom and the Grace',
      [litanyEnds, chrysostomHeading, chrysostom, amen, grace],
      ['may end the Litany', 'A Prayer of St. John Chrysostom', 'The grace'],
    ],
    [
      'the Litany and the Grace alone',
      [litanyEnds, grace],
      ['may end the Litany', 'The grace'],
    ],
    ['the Supplication alone', [], []],
  ])('comes before the closing prayers of %s', (_, ending, after) => {
    addIntercession({ name: 'Mom' });
    const text = mountWith(OfficeLines, {
      modules: [
        {
          name: 'Great Litany',
          lines: [
            { line_type: 'heading', content: 'The Great Litany' },
            speaker,
            leader('Last collect of the Litany'),
            ...ending,
          ],
        },
      ],
      intercessionsDate: MONDAY,
    }).text();
    expect(text.match(/My intercessions/g)).toHaveLength(1);
    expect(
      order(text, 'Last collect of the Litany', 'My intercessions', ...after)
    ).toBe(true);
  });

  // As the API sends them (module names stay the same in Spanish).
  const prayers = {
    name: 'Prayers',
    lines: [
      { line_type: 'heading', content: 'The Prayers' },
      { line_type: 'leader', content: 'Collect text' },
    ],
  };
  const dismissal = {
    name: 'Conclusion',
    lines: [{ line_type: 'heading', content: 'The Dismissal' }],
  };
  const nunc = {
    name: 'Nunc Dimittis',
    lines: [{ line_type: 'heading', content: 'Nunc Dimittis' }],
  };
  const order = (text, ...parts) =>
    parts
      .map((part) => text.indexOf(part))
      .every((at, i, all) => at !== -1 && (!i || all[i - 1] < at));

  it('comes after the collects at Midday Prayer, before the Dismissal', () => {
    addIntercession({ name: 'Mom' });
    const text = mountWith(OfficeLines, {
      modules: [prayers, dismissal],
      intercessionsDate: MONDAY,
      intercessionsOffice: 'office/midday_prayer',
    }).text();
    expect(
      order(text, 'Collect text', 'My intercessions', 'The Dismissal')
    ).toBe(true);
  });

  it('comes after the collects at Compline, before the Nunc Dimittis', () => {
    addIntercession({ name: 'Mom' });
    const text = mountWith(OfficeLines, {
      modules: [prayers, nunc, dismissal],
      intercessionsDate: MONDAY,
      intercessionsOffice: 'office/compline',
    }).text();
    expect(text.match(/My intercessions/g)).toHaveLength(1);
    expect(
      order(text, 'Collect text', 'My intercessions', 'Nunc Dimittis')
    ).toBe(true);
  });

  it('finds its place on iPhones before iOS 15.4, which lack findLastIndex', () => {
    const missing = vi
      .spyOn(Array.prototype, 'findLastIndex')
      .mockImplementation(() => {
        throw new TypeError('findLastIndex is not a function');
      });
    addIntercession({ name: 'Mom' });
    const text = mountWith(OfficeLines, {
      modules: [prayers, nunc, dismissal],
      intercessionsDate: MONDAY,
      intercessionsOffice: 'office/compline',
    }).text();
    missing.mockRestore();
    expect(text).toContain('Mom');
  });

  // The API translates headings and rubrics but not module names, and gives
  // all of Family Prayer's sections the same name.
  it.each([
    [
      'Spanish',
      [
        'Intercesiones, Acciones de Gracias y Alabanzas',
        'El Oficiante puede invitar al Pueblo a ofrecer intercesiones y acciones de gracias.',
        'Se puede cantar un himno o antífona.',
      ],
    ],
    [
      'Chinese',
      ['代禱、感恩與讚美', '主禮可邀請會眾代禱及感恩。', '可唱讚美詩或聖歌。'],
    ],
  ])(
    'comes after the invitation in %s too',
    (_language, [heading, invitation, hymn]) => {
      addIntercession({ name: 'Mom' });
      const text = mountWith(OfficeLines, {
        modules: [
          modules[0],
          {
            name: 'Intercessions, Thanksgivings, and Praise',
            lines: [
              { line_type: 'heading', content: heading },
              rubric(invitation),
              rubric(hymn),
            ],
          },
          modules[2],
        ],
        intercessionsDate: MONDAY,
        intercessionsOffice: 'office/morning_prayer',
      }).text();
      expect(text.match(/My intercessions/g)).toHaveLength(1);
      expect(order(text, invitation, 'My intercessions', hymn)).toBe(true);
    }
  );

  it.each([
    ['English', 'Intercessions', "The Lord's Prayer"],
    ['Spanish', 'Intercesiones', 'El Padre Nuestro'],
    ['Chinese', '代禱', '主禱文'],
  ])(
    'comes in the intercessions of Family Prayer in %s',
    (_language, heading, next) => {
      addIntercession({ name: 'Mom' });
      const section = (content, lines = []) => ({
        name: 'Daily Office Module',
        lines: [{ line_type: 'heading', content }, ...lines],
      });
      const text = mountWith(OfficeLines, {
        modules: [
          section('Praise'),
          section(heading, [rubric('Prayers may be offered.')]),
          section(next),
        ],
        intercessionsDate: MONDAY,
        intercessionsOffice: 'family/morning_prayer',
      }).text();
      expect(text.match(/My intercessions/g)).toHaveLength(1);
      expect(
        order(text, 'Prayers may be offered.', 'My intercessions', next)
      ).toBe(true);
    }
  );

  it.each([
    [
      'the Litany',
      'El Oficiante puede agregar otras oraciones y puede terminar la Letanía diciendo',
    ],
    [
      'the Supplication',
      'La Súplica puede terminar aquí o puede concluir con la oración de San Juan Crisóstomo y la Gracia.',
    ],
  ])(
    'comes before the closing prayers of %s in Spanish too',
    (_name, ending) => {
      addIntercession({ name: 'Mom' });
      const text = mountWith(OfficeLines, {
        modules: [
          {
            name: 'Great Litany',
            lines: [
              { line_type: 'heading', content: 'La Gran Letanía' },
              rubric('Para que sea dicho o cantado'),
              leader('Last collect of the Litany'),
              rubric(ending),
              grace,
            ],
          },
        ],
        intercessionsDate: MONDAY,
      }).text();
      expect(text.match(/My intercessions/g)).toHaveLength(1);
      expect(
        order(text, 'Last collect of the Litany', 'My intercessions', ending)
      ).toBe(true);
    }
  );

  it('shows only the items chosen for this office', () => {
    addIntercession({ name: 'Mom' });
    addIntercession({ name: 'Our parish', offices: ['office/morning_prayer'] });
    const at = (office) =>
      mountWith(OfficeLines, {
        modules,
        intercessionsDate: MONDAY,
        intercessionsOffice: office,
      }).text();
    expect(at('office/morning_prayer')).toContain('Our parish');
    expect(at('office/evening_prayer')).not.toContain('Our parish');
    expect(at('office/evening_prayer')).toContain('Mom');
  });

  it('is left out where no day is given, such as the Litany page', () => {
    addIntercession({ name: 'Mom' });
    const wrapper = mountWith(OfficeLines, { modules });
    expect(wrapper.text()).not.toContain('My intercessions');
  });

  it('shows names and notes with no boxes to tick', () => {
    addIntercession({ name: 'Mom', note: 'her surgery' });
    const wrapper = mountWith(MyIntercessions, { date: new Date() });
    expect(wrapper.text()).toContain('Mom');
    expect(wrapper.text()).toContain('her surgery');
    expect(wrapper.find('input').exists()).toBe(false);
  });

  it('invites starting a list when there is none, and hides when turned off', async () => {
    const wrapper = mountWith(MyIntercessions, { date: MONDAY });
    expect(wrapper.text()).toContain('Start a list');
    setShowInOffice(false);
    await flushPromises();
    expect(wrapper.html()).not.toContain('my-intercessions');
  });

  it('shows no box on a day with nothing to pray for', () => {
    addIntercession({ name: 'Mom', days: [2] });
    const wrapper = mountWith(MyIntercessions, { date: MONDAY });
    expect(wrapper.find('.my-intercessions').exists()).toBe(false);
  });

  it('names its box without hidden text, which leaves blank pages in Safari’s book view', () => {
    const box = () => mountWith(MyIntercessions, { date: MONDAY });
    const empty = box();
    addIntercession({ name: 'Mom' });
    for (const wrapper of [empty, box()]) {
      expect(wrapper.find('section').attributes('aria-label')).toBe(
        'My intercessions'
      );
      expect(wrapper.find('.visually-hidden').exists()).toBe(false);
    }
  });
});

describe('sharing settings', () => {
  const NOTE = 'Your intercessions are not included.';

  it('leaves the list out of the link, and says so when there is one', async () => {
    const wrapper = mount(ShareSettings, {
      global: {
        plugins: [UiKit],
        mocks: {
          $route: { path: '/office/morning_prayer' },
          $store: {
            dispatch: () => Promise.resolve(),
            state: { settings: { psalter: '60' }, settingAbbreviations: [] },
          },
        },
        stubs: {
          RouterLink: RouterLinkStub,
          UiSheet: { template: '<div><slot /></div>' },
        },
      },
    });
    expect(wrapper.text()).not.toContain(NOTE);
    addIntercession({ name: 'Mom', note: 'surgery' });
    panels.share = true;
    await vi.waitFor(() =>
      expect(wrapper.get('input').element.value).toContain('psalter=60')
    );
    expect(wrapper.text()).toContain(NOTE);
    expect(wrapper.get('input').element.value).not.toMatch(/Mom|surgery/);
    panels.share = false;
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

  it('saves an answer and the chosen offices, and edits an answered item', async () => {
    const wrapper = mountWith(IntercessionsPage, {});
    await wrapper.find('#intercession-name').setValue('Sam');
    await wrapper.find('#intercession-answer').setValue('An interview');
    const chip = (text) =>
      wrapper.findAll('.day-chip').find((b) => b.text() === text);
    await chip('Morning Prayer').trigger('click');
    await wrapper
      .findAll('.day-chip')
      .find((b) => b.attributes('aria-label') === 'Family Prayer at Midday')
      .trigger('click');
    await wrapper.find('form').trigger('submit');
    expect(intercessions.items[0]).toMatchObject({
      name: 'Sam',
      answer: 'An interview',
      offices: ['office/morning_prayer', 'family/midday_prayer'],
    });
    expect(wrapper.text()).toContain('An interview');
    expect(wrapper.text()).toContain(
      'Every day · Morning Prayer and Family Prayer at Midday'
    );

    // "Every office" clears the choice.
    await wrapper.find('[aria-label="Edit Sam"]').trigger('click');
    await flushPromises();
    expect(chip('Morning Prayer').attributes('aria-pressed')).toBe('true');
    await chip('Every office').trigger('click');
    await wrapper.find('form').trigger('submit');
    expect(intercessions.items[0].offices).toEqual([]);

    // Answered, then the answer written down from the Answered list.
    markAnswered(intercessions.items[0].id);
    await flushPromises();
    await wrapper.find('.is-answered [aria-label="Edit Sam"]').trigger('click');
    await flushPromises();
    await wrapper.find('#intercession-answer').setValue('Started work');
    await wrapper.find('form').trigger('submit');
    expect(intercessions.items[0]).toMatchObject({
      answer: 'Started work',
      answered: dayKey(),
    });
    expect(wrapper.find('.is-answered').text()).toContain('Started work');
  });

  it('sets a last day, and keeps past ones under Ended', async () => {
    const wrapper = mountWith(IntercessionsPage, {});
    await wrapper.find('#intercession-name').setValue('Advent retreat');
    await wrapper.find('#intercession-expires').setValue('2099-12-24');
    await wrapper.find('form').trigger('submit');
    expect(intercessions.items[0].expires).toBe('2099-12-24');
    expect(wrapper.text()).toContain('Every day · Until December 24, 2099');

    // Cleared on editing.
    await wrapper.find('[aria-label="Edit Advent retreat"]').trigger('click');
    await flushPromises();
    expect(wrapper.find('#intercession-expires').element.value).toBe(
      '2099-12-24'
    );
    await wrapper.find('#intercession-expires').setValue('');
    await wrapper.find('form').trigger('submit');
    expect(intercessions.items[0].expires).toBeNull();

    addIntercession({ name: 'Last year', expires: '2020-01-01' });
    await flushPromises();
    const ended = wrapper.find('.is-ended');
    expect(ended.text()).toContain('Prayed for until January 1, 2020');
    expect(wrapper.find('.intercession-list').text()).not.toContain(
      'Last year'
    );
    await ended
      .findAll('button')
      .find((b) => b.text().includes('Pray again'))
      .trigger('click');
    expect(wrapper.find('.is-ended').exists()).toBe(false);
    expect(intercessions.items[1].expires).toBeNull();
  });

  it('removes after confirming', async () => {
    addIntercession({ name: 'Mom' });
    const wrapper = mountWith(IntercessionsPage, {});
    await wrapper.find('[aria-label="Remove Mom"]').trigger('click');
    await flushPromises();
    expect(intercessions.items).toEqual([]);
  });
});

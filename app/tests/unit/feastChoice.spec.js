import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import CalendarCard from '@/components/CalendarCard.vue';
import FeastChoice from '@/components/FeastChoice.vue';
import Office from '@/views/Office.vue';
import Readings from '@/views/Readings.vue';
import { getKept, keepFeast, keptAlternates } from '@/helpers/feastChoice';
import { dayUrl, monthUrl, officeUrl, readingsUrl } from '@/offline/urls';
import { buildPlan } from '@/offline/sync';

vi.mock('@/offline/sync', async (original) => ({
  ...(await original()),
  requestSync: vi.fn(),
}));

const date = new Date(2026, 11, 28);
const choices = [
  { value: 'primary', name: 'John, Apostle and Evangelist', selected: true },
  { value: 'alternate', name: 'The Holy Innocents', selected: false },
];

const page = (get) => ({
  ...Office.data(),
  ...Office.methods,
  applySeasonAccentFromCard: vi.fn(),
  donateOffice: vi.fn(),
  setDocumentTitle: vi.fn(),
  serviceType: 'office',
  office: 'morning_prayer',
  calendarDate: date,
  officeSettings: { psalter: '60' },
  $http: { get },
});

describe('choosing between two feasts', () => {
  beforeEach(() => keepFeast(date, 'primary'));

  it('remembers the choice for each date', async () => {
    await keepFeast(date, 'alternate');
    await keepFeast(new Date(2026, 9, 18), 'alternate');
    expect(await keptAlternates()).toEqual(['2026-10-18', '2026-12-28']);
    await keepFeast(new Date(2026, 9, 18), 'primary');
    expect(await keptAlternates()).toEqual(['2026-12-28']);
  });

  it('lets a choice on Sunday take the place of one made on Monday', async () => {
    const sunday = new Date(2026, 11, 27);
    await keepFeast(date, 'alternate');
    await keepFeast(sunday, 'primary');
    expect(await keptAlternates()).toEqual([]);
    await keepFeast(sunday, 'alternate');
    await keepFeast(date, 'alternate');
    expect(await keptAlternates()).toEqual(['2026-12-27', '2026-12-28']);
    await keepFeast(sunday, 'primary');
    expect(await keptAlternates()).toEqual([]);
  });

  it('sends the choices with the days they bear on, and no others', () => {
    const alternates = ['2026-10-18', '2026-12-27', '2026-12-28'];
    const query = (url) => url.split('alternates=')[1] || null;
    const both = '2026-12-27,2026-12-28';
    expect(query(dayUrl(new Date(2026, 11, 24), alternates))).toBeNull();
    // The evening before is the eve of the feast kept on Sunday, which a
    // choice on Monday can change.
    expect(query(dayUrl(new Date(2026, 11, 26), alternates))).toBe(both);
    expect(query(dayUrl(new Date(2026, 11, 30), alternates))).toBe(both);
    expect(query(monthUrl(2027, 1, alternates))).toBe(both);
    expect(query(monthUrl(2026, 11, alternates))).toBeNull();
    const request = { serviceType: 'office', office: 'compline', date };
    expect(query(officeUrl({ ...request, settings: {}, alternates }))).toBe(
      both
    );
    expect(query(readingsUrl({ date, settings: {}, alternates }))).toBe(both);
  });

  it('downloads the coming days with the choices made', () => {
    const plan = buildPlan({
      now: date,
      days: 1,
      settings: {},
      readings: {},
      alternates: ['2026-12-27'],
    });
    const dated = plan.filter((item) => item.date);
    expect(dated.map((item) => item.kind)).toEqual(
      expect.arrayContaining(['office', 'day', 'readings', 'month'])
    );
    dated.forEach((item) =>
      expect(item.url).toContain('alternates=2026-12-27')
    );
  });

  it("falls back to the calendar's own feast, without forgetting", async () => {
    await keepFeast(date, 'alternate');
    const get = vi
      .fn()
      .mockRejectedValueOnce({ isOffline: true })
      .mockResolvedValue({ data: 'own' });
    const kept = await getKept({ get }, (dates) => `/day?${dates}`);
    expect(get.mock.calls).toEqual([['/day?2026-12-28'], ['/day?']]);
    expect(kept).toEqual({ url: '/day?', response: { data: 'own' } });
    expect(await keptAlternates()).toEqual(['2026-12-28']);
  });

  it('offers both feasts, and nothing on a day with one', async () => {
    const wrapper = mount(FeastChoice, {
      props: { choices },
    });
    const radios = wrapper.findAll('input');
    expect(radios.map((radio) => radio.element.checked)).toEqual([true, false]);
    await radios[1].setValue();
    expect(wrapper.emitted('choose')).toEqual([['alternate']]);
    // Not to be had: the same feast is still the one kept.
    await wrapper.setProps({ choices: [...choices] });
    expect(radios.map((radio) => radio.element.checked)).toEqual([true, false]);
    await wrapper.setProps({ choices: [] });
    expect(wrapper.find('fieldset').exists()).toBe(false);
  });

  it('says that a feast is transferred, once', async () => {
    const note =
      'transferred from December 27th, the First Sunday of Christmas';
    const picker = mount(FeastChoice, {
      props: { choices: [{ ...choices[0], note }, choices[1]] },
    });
    expect(picker.findAll('label')[0].text()).toContain(note);
    expect(picker.findAll('.feast-choice__note')).toHaveLength(1);

    const name = choices[0].name;
    const becket = {
      name: 'Thomas Becket',
      observance_note: 'may be transferred from December 29th',
    };
    const card = mount(CalendarCard, {
      props: {
        card: {
          primary_feast: name,
          commemorations: [{ name, observance_note: note }, becket],
        },
      },
      global: {
        stubs: ['Ornament', 'UiTag', 'UiIcon', 'router-link'],
        mocks: { $store: { state: {} } },
      },
    });
    expect(card.find('.office-title__note').text()).toBe(note);
    expect(card.find('.commemoration__note').text()).toBe(
      becket.observance_note
    );
    await card.setProps({ showFeastNote: false });
    expect(card.find('.office-title__note').exists()).toBe(false);
  });

  it("shows the life of the day's feast, morning and evening", async () => {
    const [john, innocents] = choices.map(({ name }) => ({
      name,
      uuid: name[0],
      ai_one_sentence: `The life of ${name}.`,
      observance_note: 'transferred',
    }));
    const card = mount(CalendarCard, {
      props: {
        card: {
          primary_feast: john.name,
          commemorations: [john],
          primary_evening_feast: innocents.name,
          evening_commemorations: [innocents, john],
        },
      },
      global: {
        stubs: ['Ornament', 'UiTag', 'UiIcon', 'router-link'],
        mocks: { $store: { state: {} } },
      },
    });
    const life = () => card.find('.office-title__life');
    expect(life().text()).toBe(john.ai_one_sentence);
    expect(life().find('router-link-stub').attributes('to')).toBe(
      '/commemorations/J'
    );
    await card.setProps({ office: 'evening_prayer' });
    // Named and noted once, in the heading.
    expect(life().text()).toBe(innocents.ai_one_sentence);
    expect(card.findAll('.commemoration__name')).toHaveLength(1);
    expect(card.findAll('.commemoration__bio')).toHaveLength(2);
    // A plain Sunday has no life to tell.
    await card.setProps({
      card: {
        primary_evening_feast: 'Sunday',
        evening_commemorations: [{ name: 'Sunday' }],
      },
    });
    expect(life().text()).toBe('');
  });

  it('loads the office of the feast chosen', async () => {
    const get = vi.fn().mockResolvedValue({
      data: { modules: [], calendar_day: { feast_choices: choices } },
    });
    const context = page(get);
    await context.chooseFeast('alternate');
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][0]).toContain('&alternates=2026-12-28');
    expect(Office.computed.feastChoices.call(context)).toEqual(choices);
  });

  it('makes one choice of the feasts and the services on the Readings page', async () => {
    const services = {
      'Holy Innocents': { name: 'Holy Innocents' },
      '<em>O</em> Tuesday': { name: '<em>O</em> Tuesday' },
    };
    const context = {
      services,
      groupServices: Object.values(services),
      service: '<em>O</em> Tuesday',
      currentGroup: 'holy_eucharist',
      calendarDate: date,
      feastChoices: [
        { value: 'primary', name: 'Holy Innocents', note: '', selected: true },
        { value: 'alternate', name: 'Becket', note: '', selected: false },
      ],
      changeService: vi.fn(),
      holy_eucharist: Object.values(services),
      keptService: Readings.methods.keptService,
      initialize: vi.fn(),
      loadAudio: vi.fn(),
    };
    const options = () =>
      Readings.computed.serviceChoices
        .call(context)
        .map((option) => [option.value, option.name, option.selected]);
    expect(options()).toEqual([
      ['Holy Innocents', 'Holy Innocents', false],
      ['alternate', 'Becket', false],
      ['<em>O</em> Tuesday', 'O Tuesday', true],
    ]);

    // The weekday's readings are only shown; another feast is kept.
    const choose = Readings.methods.choose.bind(context);
    await choose('Holy Innocents');
    expect(context.changeService).toHaveBeenCalledWith('Holy Innocents');
    expect(await keptAlternates()).toEqual([]);
    await choose('alternate');
    expect(await keptAlternates()).toEqual(['2026-12-28']);
    expect(context.initialize).toHaveBeenCalledOnce();
    expect(context.changeService).toHaveBeenLastCalledWith('Holy Innocents');

    // On a Monday, the weekday kept may come after a commemoration, and the
    // weekday not kept is offered once.
    context.feastChoices = [
      { value: 'primary', name: 'O Tuesday', selected: true },
      { value: 'alternate', name: 'Luke', selected: false },
    ];
    expect(options().map(([value]) => value)).toEqual([
      '<em>O</em> Tuesday',
      'alternate',
      'Holy Innocents',
    ]);
    context.feastChoices = [
      { value: 'primary', name: 'O Tuesday', selected: false },
      { value: 'alternate', name: 'Holy Innocents', selected: true },
    ];
    expect(options().map(([value]) => value)).toEqual([
      'primary',
      'Holy Innocents',
    ]);

    context.feastChoices = [];
    expect(options().map(([value]) => value)).toEqual([
      'Holy Innocents',
      '<em>O</em> Tuesday',
    ]);
  });

  it('drops audio that arrives for the feast no longer kept', async () => {
    vi.stubEnv('VITE_FETCH_AUDIO_ON', 'true');
    const context = page(
      vi.fn().mockImplementation(async () => {
        context.loadCount += 1;
        return { data: { audio: { single_track: ['https://a.test/1.mp3'] } } };
      })
    );
    context.isWithinSevenDays = true;
    context.loadCount = 1;
    await context.setAudioLinks('/office?');
    expect(context.audioLinks).toEqual([]);
    vi.unstubAllEnvs();
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import CalendarCard from '@/components/CalendarCard.vue';
import FeastChoice from '@/components/FeastChoice.vue';
import Office from '@/views/Office.vue';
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

  it('sends the choices with the days they bear on, and no others', () => {
    const alternates = ['2026-10-18', '2026-12-27', '2026-12-28'];
    const query = (url) => url.split('alternates=')[1] || null;
    const both = '2026-12-27,2026-12-28';
    expect(query(dayUrl(new Date(2026, 11, 25), alternates))).toBeNull();
    // The evening before is the eve of the feast kept.
    expect(query(dayUrl(new Date(2026, 11, 26), alternates))).toBe(
      '2026-12-27'
    );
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

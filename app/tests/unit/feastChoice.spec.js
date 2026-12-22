import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import CalendarCard from '@/components/CalendarCard.vue';
import FeastChoice from '@/components/FeastChoice.vue';
import Office from '@/views/Office.vue';
import { chosenFeast, rememberFeast } from '@/helpers/feastChoice';
import { officeUrl } from '@/offline/urls';

const date = new Date(2026, 11, 28);
const choices = [
  { value: 'primary', name: 'John, Apostle and Evangelist' },
  { value: 'alternate', name: 'The Holy Innocents' },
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
  beforeEach(() => rememberFeast(date, 'primary'));

  it('remembers the choice for that date only', () => {
    rememberFeast(date, 'alternate');
    expect(chosenFeast(date)).toBe('alternate');
    expect(chosenFeast(new Date(2026, 11, 27))).toBe('primary');
    rememberFeast(date, 'primary');
    expect(chosenFeast(date)).toBe('primary');
  });

  it("leaves the address of the day's own feast as the sync engine has it", () => {
    const request = { serviceType: 'office', office: 'compline', date };
    const own = officeUrl({ ...request, settings: {} });
    expect(officeUrl({ ...request, settings: {}, feast: 'primary' })).toBe(own);
    expect(officeUrl({ ...request, settings: {}, feast: 'alternate' })).toBe(
      `${own}&feast=alternate`
    );
  });

  it('offers both feasts, and nothing on a day with one', async () => {
    const wrapper = mount(FeastChoice, {
      props: { choices, selected: 'primary' },
    });
    const radios = wrapper.findAll('input');
    expect(radios.map((radio) => radio.element.checked)).toEqual([true, false]);
    await radios[1].setValue();
    expect(wrapper.emitted('choose')).toEqual([['alternate']]);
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
      data: { modules: [], calendar_day: {}, feast_choices: choices },
    });
    const context = page(get);
    await context.chooseFeast('alternate');
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0][0]).toContain('&feast=alternate');
    expect(context.feastChoices).toEqual(choices);
    expect(chosenFeast(date)).toBe('alternate');
  });

  it("goes back to the day's own feast when the other can't be loaded", async () => {
    const get = vi
      .fn()
      .mockRejectedValueOnce({ isOffline: true })
      .mockResolvedValue({ data: { modules: [], calendar_day: {} } });
    const context = page(get);
    await context.chooseFeast('alternate');
    expect(get.mock.calls[1][0]).not.toContain('feast=');
    expect(context.feast).toBe('primary');
    expect(context.offlineMiss).toBe(false);
    expect(chosenFeast(date)).toBe('primary');
  });

  it('drops audio that arrives for the feast no longer kept', async () => {
    vi.stubEnv('VITE_FETCH_AUDIO_ON', 'true');
    const context = page(
      vi.fn().mockImplementation(async () => {
        context.officeRequestUrl = '/office?feast=alternate';
        return { data: { audio: { single_track: ['https://a.test/1.mp3'] } } };
      })
    );
    context.isWithinSevenDays = true;
    context.officeRequestUrl = '/office?';
    await context.setAudioLinks('/office?');
    expect(context.audioLinks).toEqual([]);
    vi.unstubAllEnvs();
  });
});

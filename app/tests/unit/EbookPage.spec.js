import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { createStore } from 'vuex';
import Ebook from '../../src/views/Ebook.vue';
import UiKit from '../../src/ui';
import { calendarMonth } from './ebookCalendar';

const { getMock, saveMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  saveMock: vi.fn().mockResolvedValue(),
}));

vi.mock('axios', () => ({ default: { get: getMock } }));
vi.mock('@/helpers/saveFile', () => ({ saveFile: saveMock }));
vi.mock('@/helpers/storage', () => ({
  DynamicStorage: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(),
  },
}));

const OFFICE = {
  calendar_day: { primary_feast: 'A Feria' },
  modules: [
    {
      name: 'Opening Sentence',
      lines: [
        { content: 'Opening Sentence', line_type: 'heading' },
        { content: 'Grace to you and peace.', line_type: 'leader' },
      ],
    },
  ],
};

function mountPage() {
  const store = createStore({
    state: { settings: { bible_translation: 'kjv' }, availableSettings: [] },
    actions: { initializeSettings: () => {} },
  });
  return mount(Ebook, {
    global: {
      plugins: [UiKit, store],
      stubs: { RouterLink: RouterLinkStub },
    },
  });
}

// The calendar for its months, the office for anything else.
async function api(url) {
  const month = url.match(/calendar\/(\d+)-(\d+)/);
  if (month)
    return { data: await calendarMonth(Number(month[1]), Number(month[2])) };
  return { data: OFFICE };
}

describe('the e-book page', () => {
  it('makes a quarter of the chosen offices and saves it', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 16, 12));
    getMock.mockImplementation(api);
    const wrapper = mountPage();
    await flushPromises();
    expect(wrapper.text()).toContain('the KJV for the readings');
    // The season we're in, then the next three.
    const options = wrapper.findAll('#ebook-season option');
    expect(options.map((option) => option.text())).toEqual([
      'Advent 2026 (now)',
      'Christmastide 2026–27',
      'Epiphanytide 2027',
      'Lent and Holy Week 2027',
    ]);
    expect(wrapper.text()).toContain(
      'November 29 – December 24, 2026 · 26 days'
    );
    getMock.mockClear();

    // Only Compline.
    const boxes = wrapper.findAll('input[type="checkbox"]');
    await boxes[0].setValue(false); // Morning Prayer
    await boxes[2].setValue(false); // Evening Prayer
    await boxes[3].setValue(true); // Compline
    const days = wrapper.text().match(/(\d+) offices to download/)[1];
    expect(Number(days)).toBe(26);

    await wrapper.find('form').trigger('submit');
    await vi.waitFor(() => expect(wrapper.text()).toContain('is ready'), {
      timeout: 4000,
    });
    expect(getMock).toHaveBeenCalledTimes(Number(days));
    expect(getMock.mock.calls[0][0]).toContain('/office/compline/');
    expect(getMock.mock.calls[0][0]).toContain('bible_translation=kjv');

    const save = wrapper
      .findAll('button')
      .find((button) => button.text().includes('Save e-book'));
    await save.trigger('click');
    expect(saveMock).toHaveBeenCalledTimes(1);
    const [bytes, fileName, type] = saveMock.mock.calls[0];
    expect(fileName).toBe('Daily Office - Advent 2026.epub');
    expect(type).toBe('application/epub+zip');
    const files = unzipSync(bytes);
    expect(strFromU8(files.mimetype)).toBe('application/epub+zip');
    expect(
      Object.keys(files).filter((name) => name.startsWith('OEBPS/text/'))
    ).toHaveLength(Number(days));
    expect(strFromU8(files['OEBPS/content.opf'])).toContain(
      '<dc:title>The Daily Office: Advent 2026</dc:title>'
    );
    vi.useRealTimers();
  });

  it('says which office could not be downloaded', async () => {
    getMock.mockReset();
    getMock.mockImplementation(async (url) => {
      if (url.includes('/calendar/')) return api(url);
      throw new Error('Network Error');
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 16, 12));
    const wrapper = mountPage();
    await vi.runAllTimersAsync();
    await flushPromises();
    await wrapper.find('form').trigger('submit');
    await vi.runAllTimersAsync();
    await flushPromises();
    vi.useRealTimers();
    expect(wrapper.text()).toMatch(
      /Couldn't download (Morning|Evening) Prayer for/
    );
    expect(wrapper.text()).toContain('Make the e-book');
  });
});

describe('without the calendar', () => {
  it('says so and offers to try again', async () => {
    getMock.mockReset();
    getMock.mockRejectedValue(new Error('Network Error'));
    const wrapper = mountPage();
    await flushPromises();
    expect(wrapper.text()).toContain("Couldn't find the seasons");
    expect(
      wrapper.find('button[type="submit"]').attributes('disabled')
    ).toBeDefined();
  });
});

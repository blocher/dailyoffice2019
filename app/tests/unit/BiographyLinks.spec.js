import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import Commemoration from '@/components/Commemoration.vue';
import UiTag from '@/ui/UiTag.vue';

const BOOK = {
  source: 'Lesser Feasts and Fasts',
  origin: 'TEC',
  title: '',
  url: 'https://example.org/lff.pdf#page=42',
  pdf: true,
};
const BLOG = {
  source: 'For All the Saints',
  origin: 'blog',
  title: '',
  url: 'https://example.org/william-laud/',
  pdf: false,
};

function mountWith(biography_links, info = 'biography_links') {
  return mount(Commemoration, {
    props: {
      commemoration: {
        uuid: 'c1',
        name: 'William Laud',
        colors: ['red'],
        links: ['https://en.wikipedia.org/wiki/William_Laud'],
        ai_one_sentence: 'Archbishop of Canterbury.',
        biography_links,
      },
    },
    global: {
      components: { UiTag },
      mocks: { $store: { state: { settings: { commemoration_info: info } } } },
      stubs: { UiIcon: true, RouterLink: true },
    },
  });
}

describe('Commemoration Info: biography links', () => {
  it('links to every source and marks the PDFs', () => {
    const items = mountWith([BOOK, BLOG]).findAll('li');
    expect(items.map((li) => li.find('a').attributes('href'))).toEqual([
      BOOK.url,
      BLOG.url,
    ]);
    expect(items.map((li) => li.find('a').text())).toEqual([
      'Lesser Feasts and Fasts (TEC)',
      'For All the Saints (blog)',
    ]);
    expect(items.map((li) => li.find('.ui-tag').exists())).toEqual([
      true,
      false,
    ]);
    expect(items[0].text()).toMatch(/\(TEC\)\s+PDF$/);
  });

  it('names each life when a source has several', () => {
    const lives = ['Lydia', 'Dorcas'].map((title, i) => ({
      ...BOOK,
      title,
      url: `https://example.org/lff.pdf#page=${i}`,
    }));
    const links = mountWith(lives).findAll('a');
    expect(links.map((a) => a.text())).toEqual([
      'Lesser Feasts and Fasts (TEC): Lydia',
      'Lesser Feasts and Fasts (TEC): Dorcas',
    ]);
  });

  it.each([[[]], [undefined]])('shows nothing without links (%s)', (links) => {
    expect(mountWith(links).findAll('a')).toHaveLength(0);
  });

  it.each(['full_hagiography', 'wikipedia', 'off'])(
    'shows none when the reader chose %s',
    (info) => {
      expect(mountWith([BOOK], info).html()).not.toContain(BOOK.url);
    }
  );
});

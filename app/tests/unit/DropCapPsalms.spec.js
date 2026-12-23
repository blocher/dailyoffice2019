import { flushPromises, mount, RouterLinkStub } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Psalm from '../../src/views/Psalm.vue';
import OfficeLines from '../../src/components/OfficeLines.vue';
import UiKit from '../../src/ui';
import { displayState } from '../../src/helpers/displayPreferences';

vi.mock('@/helpers/storage', () => ({
  DynamicStorage: {
    getItem: vi.fn().mockResolvedValue(null),
    setItem: vi.fn().mockResolvedValue(),
  },
}));

const PSALM = {
  number: 100,
  latin_title: 'Jubilate Deo',
  topics: [],
  chant_tone: { score: null, label: 'Tone VI', book: false },
  chant_recording: null,
  verses: [1, 2].map((number) => ({
    id: number,
    number,
    section_heading: '',
    first_half: `Behold now ${number}`,
    second_half: `Second half ${number}`,
    first_half_tle: `Traditional ${number}`,
    second_half_tle: `Traditional second ${number}`,
    chant: null,
  })),
};

const MODULES = [
  {
    name: 'The Psalms',
    lines: [
      { content: 'The Psalms', line_type: 'heading' },
      { content: 'Psalm 100', line_type: 'heading' },
      { content: 'Jubilate Deo', line_type: 'subheading' },
      {
        content: 'Behold now, bless the Lord *',
        line_type: 'leader',
        indented: 'hangingIndent',
        preface: 1,
      },
      {
        content: 'all you servants of the Lord',
        line_type: 'leader',
        indented: 'indent',
      },
      {
        content: 'Lift up your hands *',
        line_type: 'congregation',
        indented: 'hangingIndent',
        preface: 2,
      },
      { content: '', line_type: 'spacer' },
      {
        content:
          'Glory be to the Father, and to the Son, and to the Holy Spirit; *',
        line_type: 'congregation',
        indented: 'hangingIndent',
      },
    ],
  },
];

async function mountPsalm(data = PSALM) {
  const wrapper = mount(Psalm, {
    global: {
      plugins: [UiKit],
      stubs: {
        RouterLink: RouterLinkStub,
        ChantPlayer: true,
        ChantScore: true,
        PointingEditor: true,
        Ornament: true,
      },
      mocks: {
        $route: { params: { number: String(data.number) } },
        $http: { get: vi.fn().mockResolvedValue({ data }) },
      },
    },
  });
  await flushPromises();
  return wrapper;
}

afterEach(() => {
  displayState.dropCaps = false;
});

describe('drop caps on psalms', () => {
  it('opens an office psalm and its Gloria Patri with drop caps', () => {
    displayState.dropCaps = true;
    const wrapper = mount(OfficeLines, { props: { modules: MODULES } });
    const opened = wrapper.findAll('p.drop-cap');
    expect(opened).toHaveLength(2);
    expect(opened[0].text()).toContain('Behold now');
    expect(opened[0].find('sup').classes()).toContain('drop-cap-number');
    expect(opened[1].text()).toContain('Glory be to the Father');
    expect(opened[0].classes()).toContain('drop-cap--woodcut');
    expect(opened[1].classes()).not.toContain('drop-cap--woodcut');
  });

  it('opens a set of versicles with a two-line initial', () => {
    displayState.dropCaps = true;
    const wrapper = mount(OfficeLines, {
      props: {
        modules: [
          {
            name: 'Preces',
            lines: [
              { content: 'The Preces', line_type: 'heading' },
              {
                content: 'O Lord, open our lips;',
                line_type: 'leader_dialogue',
                drop_cap: true,
              },
              {
                content: 'And our mouth shall proclaim your praise.',
                line_type: 'congregation_dialogue',
              },
            ],
          },
        ],
      },
    });
    const opened = wrapper.findAll('p.drop-cap');
    expect(opened).toHaveLength(1);
    expect(opened[0].classes()).toContain('drop-cap--dialogue');
    expect(opened[0].text()).toBe('O Lord, open our lips;');
  });

  it('leaves office psalms plain with drop caps off', () => {
    const wrapper = mount(OfficeLines, { props: { modules: MODULES } });
    expect(wrapper.findAll('.drop-cap')).toHaveLength(0);
  });

  it("opens the psalm page at the psalm's first verse", async () => {
    displayState.dropCaps = true;
    const wrapper = await mountPsalm();
    const opened = wrapper.findAll('p.drop-cap');
    expect(opened).toHaveLength(1);
    expect(opened[0].text()).toContain('Behold now 1');
    expect(opened[0].classes()).toContain('drop-cap--woodcut');
    expect(opened[0].find('sup').classes()).toContain('drop-cap-number');
  });

  it('leaves a psalm under a painted initial plain, but not its Gloria', () => {
    displayState.dropCaps = true;
    const lines = MODULES[0].lines.map((line) => ({
      ...line,
      content:
        { 'Psalm 100': 'Psalm 134', 'Jubilate Deo': 'Ecce nunc' }[
          line.content
        ] || line.content,
    }));
    const wrapper = mount(OfficeLines, {
      props: { modules: [{ name: 'The Psalms', lines }] },
    });
    expect(wrapper.find('.painted-title').exists()).toBe(true);
    const opened = wrapper.findAll('p.drop-cap');
    expect(opened).toHaveLength(1);
    expect(opened[0].text()).toContain('Glory be to the Father');
  });

  it.each([
    ['MAGNIFICAT', 0],
    ['SURGE, ILLUMINARE', 1],
  ])('opens %s with only one initial', (title, count) => {
    displayState.dropCaps = true;
    const lines = [
      { content: title, line_type: 'heading' },
      { content: 'A Song', line_type: 'subheading' },
      {
        content: 'The first line *',
        line_type: 'congregation',
        indented: 'hangingIndent',
        drop_cap: true,
      },
    ];
    const wrapper = mount(OfficeLines, {
      props: { modules: [{ name: 'First Canticle', lines }] },
    });
    expect(wrapper.findAll('.painted-title')).toHaveLength(1 - count);
    expect(wrapper.findAll('p.drop-cap--woodcut')).toHaveLength(count);
    expect(wrapper.findAll('p.drop-cap')).toHaveLength(count);
  });

  it('leaves the page of a psalm with a painted initial plain', async () => {
    displayState.dropCaps = true;
    const wrapper = await mountPsalm({
      ...PSALM,
      number: 134,
      latin_title: 'Ecce nunc',
    });
    expect(wrapper.find('.painted-title').exists()).toBe(true);
    expect(wrapper.findAll('p.drop-cap')).toHaveLength(0);
  });
});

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
  number: 134,
  latin_title: 'Ecce nunc',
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
      { content: 'Psalm 134', line_type: 'heading' },
      { content: 'Ecce nunc', line_type: 'subheading' },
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

async function mountPsalm() {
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
        $route: { params: { number: '134' } },
        $http: { get: vi.fn().mockResolvedValue({ data: PSALM }) },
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
    expect(opened[0].find('sup').classes()).toContain('drop-cap-number');
  });
});

describe('an opening that stands alone', () => {
  it('sits in its own line, before the rubric that follows it', () => {
    displayState.dropCaps = true;
    const wrapper = mount(OfficeLines, {
      props: {
        modules: [
          {
            name: 'Confession of Sin',
            lines: [
              { content: 'Confession of Sin', line_type: 'heading' },
              {
                content: 'Let us humbly confess our sins to Almighty God.',
                line_type: 'leader',
                drop_cap: true,
              },
              {
                content:
                  'Silence is kept. All kneeling, the Officiant and People say',
                line_type: 'rubric',
              },
            ],
          },
        ],
      },
    });
    const lines = wrapper.findAll('.office-line');
    const opening = lines.findIndex((line) => line.find('p.drop-cap').exists());
    expect(opening).toBe(1);
    // book.css keeps the initial to itself when the next line is a rubric.
    expect(lines[opening + 1].find(':scope > p.rubric').exists()).toBe(true);
    displayState.dropCaps = false;
  });
});

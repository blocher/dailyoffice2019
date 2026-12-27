import { readdirSync } from 'node:fs';
import { mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import PaintedTitle from '../../src/components/PaintedTitle.vue';
import OfficeLines from '../../src/components/OfficeLines.vue';
import { displayState } from '../../src/helpers/displayPreferences';
import {
  canticlePicture,
  markPaintedTitles,
  psalmSection,
} from '../../src/helpers/paintedInitials';
import initials from '../../src/data/psalmInitials.json';
import library from './canticles.fixture.json';
import crops from '../../scripts/psalm-initials.json';

const { canticles } = library;
const FOLDER = 'public/painted/psalms';

const mountTitle = (picture, title) =>
  mount(PaintedTitle, {
    props: { picture: String(picture), title, titleClass: 'page-lede' },
  });

beforeEach(() => {
  displayState.dropCaps = true;
});
afterEach(() => {
  displayState.dropCaps = false;
});

describe('PaintedTitle', () => {
  it('opens the Latin title with its painted initial and links to its page', () => {
    const wrapper = mountTitle(130, 'De profundis');
    expect(wrapper.get('img').attributes('src')).toBe(
      '/painted/psalms/130.webp'
    );
    // The picture is the D; screen readers hear the whole title.
    expect(wrapper.get('[aria-hidden="true"]').attributes('data-rest')).toBe(
      'e profundis'
    );
    expect(wrapper.get('.page-lede').text()).toBe('De profundis');
    // The picture is the link; what it is stands only in the tooltip.
    const about =
      'Historiated initial D: Jonah climbs out of the whale. ' +
      'Lewis Psalter, fol. 159r';
    const link = wrapper.get('a:has(img)');
    expect(wrapper.text()).toBe('De profundis');
    expect(link.attributes('title')).toBe(about);
    expect(link.get('img').attributes('alt')).toBe(about);
    expect(link.attributes('href')).toMatch(/lewis_e_185\.html#a159r$/);
  });

  it('names the manuscript of a letter from another one', () => {
    const link = mountTitle(4, 'Cum invocarem').get('a');
    expect(link.attributes('title')).toBe(
      'Historiated initial C: A king asleep in bed. Bute Psalter, fol. 3'
    );
    expect(link.attributes('href')).toBe(
      'https://www.getty.edu/art/collection/object/109CV2'
    );
  });

  it('sets the letter I, a tall strip, taller than the others', () => {
    const size = (...title) =>
      Number(
        mountTitle(...title)
          .get('img')
          .element.style.getPropertyValue('--size')
      );
    expect(size(130, 'De profundis')).toBe(1);
    expect(size(43, 'Judica me, Deus')).toBeGreaterThan(1.5);
    // So is a letter with a long stem.
    expect(size(121, 'Levavi oculos')).toBeGreaterThan(1.5);
  });

  it('calls the J an I', () => {
    const tooltip = (...title) =>
      mountTitle(...title)
        .get('a')
        .attributes('title');
    expect(tooltip(43, 'Judica me, Deus')).toMatch(/^Historiated initial I: /);
  });

  it('shows the title alone for a psalm without an initial', () => {
    const wrapper = mountTitle(100, 'Jubilate Deo');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.text()).toBe('Jubilate Deo');
  });

  it('shows the title alone with the Initials setting off', async () => {
    const wrapper = mountTitle(130, 'De profundis');
    displayState.dropCaps = false;
    await wrapper.vm.$nextTick();
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.text()).toBe('De profundis');
  });

  it('shows the whole title when the picture cannot be loaded', async () => {
    const wrapper = mountTitle(130, 'De profundis');
    await wrapper.get('img').trigger('error');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.text()).toBe('De profundis');
    // The next psalm tries its own.
    await wrapper.setProps({ picture: '131', title: 'Domine, non est' });
    expect(wrapper.find('img').exists()).toBe(true);
  });
});

describe('the psalms of an office', () => {
  const heading = (content) => ({ line_type: 'heading', content });
  const subheading = (content) => ({ line_type: 'subheading', content });
  const mountLines = (...lines) =>
    mount(OfficeLines, { props: { modules: [{ name: 'Psalms', lines }] } });

  it('open their Latin titles with the painted initials', () => {
    const wrapper = mountLines(
      heading('The Psalms Appointed'),
      subheading('Sixty Day Cycle'),
      heading('Psalm 130'),
      subheading('De profundis'),
      heading('Psalm 78:1-18'),
      subheading('Attendite, popule')
    );
    expect(wrapper.findAll('img').map((i) => i.attributes('src'))).toEqual([
      '/painted/psalms/130.webp',
      '/painted/psalms/78.webp',
    ]);
    expect(wrapper.findAll('h4.subheading')).toHaveLength(3);
    expect(wrapper.findAll('h4')[0].text()).toBe('Sixty Day Cycle');
  });

  it('stand beside the initial with their text, up to the next title', () => {
    const verse = { line_type: 'leader', content: 'Out of the deep *' };
    const gloria = { ...verse, content: 'Glory be to the Father, *' };
    const lines = [
      heading('Psalm 130'),
      subheading('De profundis'),
      verse,
      gloria,
      { ...verse, content: 'as it was in the beginning' },
      heading('Psalm 100'), // has no initial
      subheading('Jubilate Deo'),
      verse,
    ];
    expect(markPaintedTitles(lines).map(({ beside }) => beside)).toEqual([
      undefined,
      'text',
      'text',
      'gloria',
      'gloria',
      undefined,
      undefined,
      undefined,
    ]);
    const wrapper = mountLines(...lines);
    expect(wrapper.findAll('.beside-initial')).toHaveLength(2);
    expect(wrapper.findAll('.beside-initial-gloria')).toHaveLength(2);
  });

  it('keep a title that the picture is not the first letter of', () => {
    const wrapper = mountLines(heading('Psalm 130'), subheading('Another'));
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.get('h4').text()).toBe('Another');
  });

  const section = (letter) => ({ ...subheading(letter), psalm_section: true });
  const pictures = (wrapper) =>
    wrapper.findAll('img').map((i) => i.attributes('src').slice(16, -5));
  const headings = (wrapper) => wrapper.findAll('h4').map((h) => h.text());

  it('head each section of Psalm 119 with its own title', () => {
    const wrapper = mountLines(
      heading('Psalm 119:1-16'),
      subheading('Beati immaculati'),
      section('Aleph'),
      { line_type: 'leader', content: 'Blessed are those *' },
      section('Beth'),
      { line_type: 'leader', content: 'How shall a young man *' }
    );
    expect(pictures(wrapper)).toEqual(['119', 'beth']);
    expect(headings(wrapper)).toEqual([
      'Beati immaculati',
      'Aleph',
      'In quo corrigit?',
      'Beth',
    ]);
  });

  it('are as the server sends them with the Initials setting off', () => {
    displayState.dropCaps = false;
    const wrapper = mountLines(
      heading('Psalm 119:105-128'),
      subheading('Beati immaculati'),
      section('Nun'),
      section('Samekh')
    );
    expect(pictures(wrapper)).toEqual([]);
    expect(headings(wrapper)).toEqual(['Beati immaculati', 'Nun', 'Samekh']);
  });

  it('begin with the title of the first section they have', () => {
    const wrapper = mountLines(
      heading('Psalm 119:105-128'),
      subheading('Beati immaculati'),
      section('Nun'),
      section('Samekh'),
      section('Ayin')
    );
    expect(headings(wrapper)).toEqual([
      'Lucerna pedibus meis',
      'Nun',
      'Iniquos odio habui',
      'Samekh',
      'Feci judicium',
      'Ayin',
    ]);
    expect(pictures(wrapper)).toEqual(['nun', 'samekh', 'ayin']);
  });

  it('keep the title of Psalm 119 when they begin within a section', () => {
    const wrapper = mountLines(
      heading('Psalm 119:12-24'),
      subheading('Beati immaculati'),
      { line_type: 'leader', content: 'Blessed are you *' },
      section('Gimel')
    );
    expect(pictures(wrapper)).toEqual(['119', 'gimel']);
  });
});

describe('the sections of Psalm 119', () => {
  it('have the right letter wherever they have a picture', () => {
    const letters = Object.keys(crops).filter((k) => crops[k].vulgate === 118);
    expect(letters).toHaveLength(22);
    for (const key of letters) {
      const name =
        key === '119' ? 'Aleph' : key[0].toUpperCase() + key.slice(1);
      const { title, picture } = psalmSection(name);
      expect(picture).toBe(key);
      expect(title, name).toBe(crops[key].latin);
      expect(initials[key].letter, name).toBe(title[0]);
    }
    expect(psalmSection('Omega')).toBe(null);
  });
});

describe('the canticles', () => {
  it('open with a painted initial in the office', () => {
    const lines = [
      { line_type: 'heading', content: 'TE DEUM LAUDAMUS' },
      { line_type: 'subheading', content: 'We Praise You, O God' },
    ];
    const wrapper = mount(OfficeLines, {
      props: { modules: [{ name: 'First Canticle', lines }] },
    });
    expect(wrapper.get('img').attributes('src')).toBe(
      '/painted/psalms/te-deum.webp'
    );
    expect(wrapper.get('h2').text()).toBe('TE DEUM LAUDAMUS');
    expect(wrapper.get('h4').text()).toBe('We Praise You, O God');
  });

  it('have the right letter wherever they have a picture', () => {
    const without = [];
    for (const { latin_name: name } of canticles) {
      const picture = canticlePicture(name);
      if (picture) expect(initials[picture].letter, name).toBe(name[0]);
      else without.push(name);
    }
    expect(without.sort()).toEqual([
      'Gloria in excelsis',
      'Pascha nostrum',
      'Phos hilaron',
      'Surge, illuminare',
    ]);
  });

  it('are not mistaken for other headings', () => {
    const lines = [
      { line_type: 'heading', content: 'Confession of Sin' },
      { line_type: 'subheading', content: 'Benedictus' },
    ];
    expect(markPaintedTitles(lines)).toEqual(lines);
  });
});

describe('the painted initials', () => {
  it('has a picture for each psalm listed, and no others', () => {
    const files = readdirSync(FOLDER).filter((name) => name.endsWith('.webp'));
    expect(files.map((name) => name.slice(0, -5)).sort()).toEqual(
      Object.keys(initials).sort()
    );
    const made = Object.keys(crops).filter((n) => !crops[n].left_out);
    expect(Object.keys(initials)).toEqual(made);
  });

  // The psalter shows God the Father as a man in many letters. Those are
  // replaced: only signs may stand for him or for the Holy Spirit.
  it('show neither the Father nor the Holy Spirit as a man', () => {
    const scenes = Object.values(initials).map(({ scene }) => scene);
    const signs = /hand of God|dove of the Holy Spirit/g;
    const named = scenes.filter((scene) =>
      /God|Father|Holy Spirit|Trinity|Creator/.test(
        scene.replace(signs, '')
      )
    );
    expect(named).toEqual([]);
  });

  it('describes every scene', () => {
    for (const [number, { scene }] of Object.entries(initials)) {
      expect(scene, number).toMatch(/\S.*[^.\s]$/);
    }
  });
});

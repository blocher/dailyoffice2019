import { readdirSync } from 'node:fs';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import PsalmTitle from '../../src/components/PsalmTitle.vue';
import initials from '../../src/data/psalmInitials.json';
import crops from '../../scripts/psalm-initials.json';

const FOLDER = 'public/psalm-initials';

const mountTitle = (number, title) =>
  mount(PsalmTitle, { props: { number, title } });

describe('PsalmTitle', () => {
  it('opens the Latin title with its painted initial and says what it shows', () => {
    const wrapper = mountTitle(130, 'De profundis');
    expect(wrapper.get('img').attributes('src')).toBe(
      '/psalm-initials/130.webp'
    );
    // The picture is the D; screen readers hear the whole title.
    expect(wrapper.get('[aria-hidden="true"]').text()).toBe('e profundis');
    expect(wrapper.get('.visually-hidden').text()).toBe('De profundis');
    expect(wrapper.text()).toContain('Jonah climbs out of the whale.');
  });

  it('sets the letter I, a tall strip, taller than the others', () => {
    const tall = '.psalm-title__initial--tall';
    expect(mountTitle(43, 'Judica me, Deus').find(tall).exists()).toBe(true);
    expect(mountTitle(130, 'De profundis').find(tall).exists()).toBe(false);
  });

  it('shows the title alone for a psalm without an initial', () => {
    const wrapper = mountTitle(100, 'Jubilate Deo');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.text()).toBe('Jubilate Deo');
  });

  it('shows the whole title when the picture cannot be loaded', async () => {
    const wrapper = mountTitle(130, 'De profundis');
    await wrapper.get('img').trigger('error');
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.text()).toBe('De profundis');
    // The next psalm tries its own.
    await wrapper.setProps({ number: 131, title: 'Domine, non est' });
    expect(wrapper.find('img').exists()).toBe(true);
  });
});

describe('the painted initials', () => {
  it('has a picture for each psalm listed, and no others', () => {
    const files = readdirSync(FOLDER).filter((name) => name.endsWith('.webp'));
    expect(files.map((name) => parseInt(name, 10)).sort()).toEqual(
      Object.keys(initials).map(Number).sort()
    );
    const made = Object.keys(crops).filter((n) => !crops[n].left_out);
    expect(Object.keys(initials)).toEqual(made);
  });

  it('describes every scene', () => {
    for (const [number, { scene }] of Object.entries(initials)) {
      expect(scene, `Psalm ${number}`).toMatch(/\S.*[^.\s]$/);
    }
  });
});

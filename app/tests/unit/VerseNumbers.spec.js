// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import OfficeCongregation from '@/components/OfficeCongregation.vue';
import OfficeLeader from '@/components/OfficeLeader.vue';

const css = fs.readFileSync(
  path.resolve(__dirname, '../../src/styles/book.css'),
  'utf8'
);

describe('verse numbers (Display → Verse numbers)', () => {
  it('marks the verse number of a psalm line in the offices', () => {
    for (const component of [OfficeLeader, OfficeCongregation]) {
      const wrapper = mount(component, {
        props: {
          line: {
            id: 'x',
            content: 'The Lord is my shepherd; *',
            preface: '1',
          },
        },
      });
      expect(wrapper.find('sup.verse-number').text()).toContain('1');
    }
  });

  it('hides every kind of verse and chapter marker when turned off', () => {
    const rule = css.slice(css.indexOf("[data-verse-numbers='hidden']"));
    for (const marker of [
      '.versenum',
      '.chapternum',
      '.verse-num',
      '.vnumVis',
      '.verse-number',
    ]) {
      expect(rule.slice(0, rule.indexOf('}'))).toContain(marker);
    }
    expect(rule.slice(0, rule.indexOf('}'))).toContain('display: none');
    // The KJV Apocrypha's bare superscripts, in reading text only.
    expect(rule.slice(0, rule.indexOf('}'))).toContain(
      ':is(.officeHTML, .readingText) sup:not([class])'
    );
  });
});

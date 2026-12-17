// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';

import OfficeCongregation from '@/components/OfficeCongregation.vue';
import OfficeCongregationDialogue from '@/components/OfficeCongregationDialogue.vue';
import OfficeLeader from '@/components/OfficeLeader.vue';
import OfficeLeaderDialogue from '@/components/OfficeLeaderDialogue.vue';

const line = (content, extra = {}) => ({ id: 'x', content, ...extra });

describe('the sign of the cross', () => {
  it('sets ✠ in its own red span in each kind of spoken line', () => {
    for (const component of [
      OfficeLeader,
      OfficeCongregation,
      OfficeLeaderDialogue,
      OfficeCongregationDialogue,
    ]) {
      const wrapper = mount(component, {
        props: { line: line('✠ O God, make speed to save us;') },
      });
      const cross = wrapper.find('.sign-of-the-cross');
      expect(cross.exists()).toBe(true);
      expect(cross.text()).toBe('✠');
      expect(cross.attributes('aria-label')).toBe('sign of the cross');
      expect(wrapper.text()).toContain('✠ O God, make speed to save us;');
    }
  });

  it('marks only a cross that opens the line as leading', () => {
    const opening = mount(OfficeLeader, {
      props: { line: line('✠ O God, make speed to save us;') },
    });
    expect(
      opening.find('.sign-of-the-cross').classes('sign-of-the-cross--leading')
    ).toBe(true);
    const within = mount(OfficeLeader, {
      props: { line: line('He ✠ pardons and absolves all those who') },
    });
    expect(
      within.find('.sign-of-the-cross').classes('sign-of-the-cross--leading')
    ).toBe(false);
  });

  it('keeps the space before a canticle asterisk', () => {
    const wrapper = mount(OfficeCongregation, {
      props: {
        line: line('✠ My soul magnifies the Lord, *', {
          indented: 'hangingIndent',
        }),
      },
    });
    expect(wrapper.find('strong').text()).toBe(
      '✠ My soul magnifies the Lord, *'
    );
    const leader = mount(OfficeLeader, {
      props: {
        line: line('✠ Lord, now let your servant depart in peace, *', {
          extra_space_before: true,
        }),
      },
    });
    expect(leader.find('p').text()).toContain('peace, *');
  });

  it('leaves lines without the mark as they were', () => {
    const wrapper = mount(OfficeCongregation, {
      props: { line: line('And our mouth shall proclaim your praise.') },
    });
    expect(wrapper.find('.sign-of-the-cross').exists()).toBe(false);
    expect(wrapper.find('strong').text()).toBe(
      'And our mouth shall proclaim your praise.'
    );
  });
});

import { mount } from '@vue/test-utils';
import { expect, it } from 'vitest';
import { nextTick } from 'vue';
import ChantedLines from './ChantedLines.vue';
import OfficeLines from '@/components/OfficeLines.vue';
import { choose, role } from './settings';
import { displayState } from '@/helpers/displayPreferences';

it('leaves the normal Office and the existing Psalter preference alone until requested', async () => {
  const modules = [
    {
      name: 'Preces',
      lines: [
        {
          id: 'v',
          line_type: 'leader_dialogue',
          content: 'O Lord, open our lips;',
        },
        {
          id: 'r',
          line_type: 'congregation_dialogue',
          content: 'And our mouth shall proclaim your praise.',
        },
      ],
    },
  ];
  const original = JSON.stringify(modules);
  const psalter = displayState.chantMode;
  expect(role.value).toBe('off');
  const plain = mount(OfficeLines, { props: { modules } });
  expect(plain.find('svg').exists()).toBe(false);
  expect(plain.text()).toContain('O Lord, open our lips;');
  plain.unmount();
  choose('book');
  const sung = mount(ChantedLines, { props: { modules } });
  try {
    expect(sung.findAll('button.audition')).toHaveLength(1);
    expect(sung.find('button').attributes('aria-label')).toContain('People');
    expect(sung.text()).toContain('O Lord, open our lips;');
    choose('leader');
    await nextTick();
    const buttons = sung.findAll('button.audition');
    expect(buttons).toHaveLength(2);
    expect(buttons[0].attributes('aria-label')).toContain('Officiant');
    expect(buttons[1].attributes('aria-label')).toContain('People');
    expect(
      sung.findAll('[data-line-id]').map((x) => x.attributes('data-line-id'))
    ).toEqual(['v', 'r']);
    expect(JSON.stringify(modules)).toBe(original);
    expect(displayState.chantMode).toBe(psalter);
  } finally {
    sung.unmount();
    choose('off');
  }
});

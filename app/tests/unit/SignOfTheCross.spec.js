// @vitest-environment jsdom

import { mount } from '@vue/test-utils';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';

import OfficeCongregation from '@/components/OfficeCongregation.vue';
import OfficeCongregationDialogue from '@/components/OfficeCongregationDialogue.vue';
import OfficeLeader from '@/components/OfficeLeader.vue';
import OfficeLeaderDialogue from '@/components/OfficeLeaderDialogue.vue';
import { displayState } from '@/helpers/displayPreferences';
import {
  markCrossLines,
  RULES,
  shownContent,
  withCross,
} from '@/helpers/signOfTheCross';

const line = (content, extra = {}) => ({
  id: 'x',
  content,
  line_type: 'leader',
  ...extra,
});

describe('the sign of the cross by a line’s place', () => {
  beforeEach(() => {
    displayState.signOfTheCross = true;
  });
  afterEach(() => {
    displayState.signOfTheCross = false;
  });
  const shown = (lines, name) =>
    markCrossLines(lines, name).map((l) => shownContent(l));

  it('opens each opening sentence with the cross', () => {
    expect(
      shown(
        [
          line('Opening Sentence', { line_type: 'heading' }),
          line(
            'The hour is coming, and is now here, when the true worshipers will worship the Father.'
          ),
          line('JOHN 4:23', { line_type: 'citation' }),
        ],
        'Opening Sentence'
      )
    ).toEqual([
      'Opening Sentence',
      '✠ The hour is coming, and is now here, when the true worshipers will worship the Father.',
      'JOHN 4:23',
    ]);
  });

  it('leaves Compline’s opening versicle to its cross at “Our help”', () => {
    expect(
      shown(
        [
          line('Opening Sentence', { line_type: 'heading' }),
          line(
            'The Lord Almighty grant us a peaceful night and a perfect end.',
            {
              line_type: 'leader_dialogue',
            }
          ),
          line('Our help is in the Name of the Lord;', {
            line_type: 'leader_dialogue',
          }),
        ],
        'Opening Sentence'
      ).slice(1)
    ).toEqual([
      'The Lord Almighty grant us a peaceful night and a perfect end.',
      '✠ Our help is in the Name of the Lord;',
    ]);
  });

  it('marks “O God, make speed” only where it opens its section', () => {
    const preces = [
      line('The Preces', { line_type: 'heading' }),
      line('O Lord, open our lips;', { line_type: 'leader_dialogue' }),
      line('And our mouth shall proclaim your praise.', {
        line_type: 'congregation_dialogue',
      }),
      line('O God, make speed to save us;', { line_type: 'leader_dialogue' }),
    ];
    expect(shown(preces, 'Preces')).toEqual([
      'The Preces',
      'O Lord, ✠ open our lips;',
      'And our mouth shall proclaim your praise.',
      'O God, make speed to save us;',
    ]);
    const midday = [
      line('Invitatory', { line_type: 'heading' }),
      line('O God, make speed to save us;', { line_type: 'leader_dialogue' }),
    ];
    expect(shown(midday, 'Invitatory')[1]).toBe(
      '✠ O God, make speed to save us;'
    );
  });

  it('leaves the lines themselves unchanged', () => {
    const lines = [line('A sentence.')];
    const marked = markCrossLines(lines, 'Opening Sentence');
    expect(marked[0]).not.toBe(lines[0]);
    expect(lines[0].cross_first).toBeUndefined();
  });
});

describe('the places for the sign of the cross', () => {
  it('marks the customary places, in both language styles', () => {
    const cases = {
      'O Lord, open our lips;': 'O Lord, ✠ open our lips;',
      'O Lord, open thou our lips;': 'O Lord, ✠ open thou our lips;',
      'O God, make speed to save us;': '✠ O God, make speed to save us;',
      'Our help is in the Name of the Lord;':
        '✠ Our help is in the Name of the Lord;',
      'Blessed be the Lord, the God of Israel; *':
        '✠ Blessed be the Lord, the God of Israel; *',
      'Blessed be the Lord God of Israel, *':
        '✠ Blessed be the Lord God of Israel, *',
      'My soul magnifies the Lord, *': '✠ My soul magnifies the Lord, *',
      'My soul doth magnify the Lord, *': '✠ My soul doth magnify the Lord, *',
      'Lord, now let your servant depart in peace, *':
        '✠ Lord, now let your servant depart in peace, *',
      'Lord, now lettest thou thy servant depart in peace, *':
        '✠ Lord, now lettest thou thy servant depart in peace, *',
      'the resurrection of the body,': 'the resurrection ✠ of the body,',
      'May almighty God grant us forgiveness of all our sins.':
        '✠ May almighty God grant us forgiveness of all our sins.',
      'The almighty and merciful Lord, Father, Son, and Holy Spirit, bless us and keep us. Amen.':
        '✠ The almighty and merciful Lord, Father, Son, and Holy Spirit, bless us and keep us. Amen.',
    };
    for (const [text, marked] of Object.entries(cases)) {
      expect(withCross(text), text).toBe(marked);
    }
  });

  it('marks the pardon in the absolution', () => {
    expect(
      withCross(
        'Almighty God ... live. He pardons and absolves all who truly repent.'
      )
    ).toBe(
      'Almighty God ... live. ✠ He pardons and absolves all who truly repent.'
    );
    expect(
      withCross(
        'The Almighty and merciful Lord grant you absolution and remission of all your sins.'
      )
    ).toMatch(/^✠ The Almighty/);
  });

  it('leaves other text alone', () => {
    for (const text of [
      'O Lord, make haste to help us.',
      // Said by a lay officiant, it is a prayer, not an absolution.
      'Grant to your faithful people, merciful Lord, pardon and peace; that we may be cleansed from all our sins.',
      'And grant that in the world to come we may have life everlasting. Amen.',
      'Let us bless the Lord.',
      // The creed's cross is at the resurrection of the body.
      'and the life everlasting. Amen.',
      // Customs without good support: left unmarked.
      'The Lord Almighty grant us a peaceful night and a perfect end.',
      'let us never be put to shame.',
      'The grace of our Lord Jesus Christ, and the love of God, and the fellowship of the Holy Spirit, be with us all evermore.',
      'May the God of hope fill us with all joy and peace in believing through the power of the Holy Spirit.',
      // Family Morning Prayer's Psalm 51:15 is not the office's versicle.
      'O Lord, open my lips, and my mouth shall proclaim your praise.',
      null,
    ]) {
      expect(withCross(text), String(text)).toBeNull();
    }
    expect(withCross('✠ O God, make speed to save us;')).toBeNull();
  });

  it('uses no lookbehind, which stops the app on iPhones before iOS 16.4', () => {
    for (const rule of RULES) {
      expect(rule.source).not.toMatch(/\(\?<[=!]/);
    }
  });

  it('still matches the Prayer Book texts the server sends', () => {
    // A guard against a text's wording changing under a rule.
    const site = path.resolve(__dirname, '../../../site/office/api');
    const texts = fs
      .readdirSync(path.join(site, 'texts'))
      .filter((name) => name.endsWith('.csv'))
      .map((name) => fs.readFileSync(path.join(site, 'texts', name), 'utf8'));
    texts.push(fs.readFileSync(path.join(site, 'views', 'index.py'), 'utf8'));
    const lines = texts.flatMap((text) =>
      [...text.matchAll(/"([^"\n]+)"/g)].map((match) => match[1].trim())
    );
    for (const rule of RULES) {
      expect(
        lines.some((text) => rule.test(text)),
        String(rule)
      ).toBe(true);
    }
  });
});

describe('Display → Sign of the cross', () => {
  beforeEach(() => {
    displayState.signOfTheCross = true;
  });
  afterEach(() => {
    displayState.signOfTheCross = false;
  });

  it('marks only spoken lines, and only when turned on', () => {
    const versicle = line('O God, make speed to save us;', {
      line_type: 'leader_dialogue',
    });
    expect(shownContent(versicle)).toBe('✠ O God, make speed to save us;');
    expect(
      shownContent(
        line('O God, make speed to save us;', { line_type: 'rubric' })
      )
    ).toBe('O God, make speed to save us;');
    displayState.signOfTheCross = false;
    expect(shownContent(versicle)).toBe('O God, make speed to save us;');
  });

  it('sets ✠ in its own red span in each kind of spoken line', () => {
    for (const [component, lineType] of [
      [OfficeLeader, 'leader'],
      [OfficeCongregation, 'congregation'],
      [OfficeLeaderDialogue, 'leader_dialogue'],
      [OfficeCongregationDialogue, 'congregation_dialogue'],
    ]) {
      const wrapper = mount(component, {
        props: {
          line: line('O God, make speed to save us;', { line_type: lineType }),
        },
      });
      const cross = wrapper.find('.sign-of-the-cross');
      expect(cross.exists(), lineType).toBe(true);
      expect(cross.text()).toBe('✠');
      expect(cross.attributes('aria-label')).toBe('sign of the cross');
      expect(wrapper.text()).toContain('✠ O God, make speed to save us;');
    }
  });

  it('marks only a cross that opens the line as leading', () => {
    const opening = mount(OfficeLeader, {
      props: { line: line('O God, make speed to save us;') },
    });
    expect(
      opening.find('.sign-of-the-cross').classes('sign-of-the-cross--leading')
    ).toBe(true);
    const within = mount(OfficeLeader, {
      props: {
        line: line('Almighty God ... He pardons and absolves all who repent.'),
      },
    });
    expect(
      within.find('.sign-of-the-cross').classes('sign-of-the-cross--leading')
    ).toBe(false);
  });

  it('keeps the space before a canticle asterisk', () => {
    const wrapper = mount(OfficeCongregation, {
      props: {
        line: line('My soul magnifies the Lord, *', {
          line_type: 'congregation',
          indented: 'hangingIndent',
        }),
      },
    });
    expect(wrapper.find('strong').text()).toBe(
      '✠ My soul magnifies the Lord,\u00a0*'
    );
  });

  // The audio player wraps each word of the page in a span of its own.
  it.each([
    [
      OfficeLeaderDialogue,
      'O Lord, open our lips;',
      'O Lord, ✠ open our lips;',
    ],
    [
      OfficeCongregation,
      'the resurrection of the body,',
      'the resurrection ✠ of the body,',
    ],
  ])(
    'can be turned on and off once the audio player has marked the words (%#)',
    async (component, plain, marked) => {
      displayState.signOfTheCross = false;
      const wrapper = mount(component, { props: { line: line(plain) } });
      const words = () => wrapper.findAll('p').at(-1).element;
      const wrapWords = () => {
        const walker = document.createTreeWalker(
          words(),
          window.NodeFilter.SHOW_TEXT
        );
        const texts = [];
        while (walker.nextNode()) texts.push(walker.currentNode);
        for (const text of texts) {
          for (const word of [...text.data.matchAll(/\p{L}+/gu)].reverse()) {
            const range = document.createRange();
            range.setStart(text, word.index);
            range.setEnd(text, word.index + word[0].length);
            const span = document.createElement('span');
            span.className = 'audio-word';
            range.surroundContents(span);
          }
        }
      };
      wrapWords();
      displayState.signOfTheCross = true;
      await nextTick();
      expect(words().textContent.trim()).toBe(marked);
      wrapWords();
      displayState.signOfTheCross = false;
      await nextTick();
      expect(words().textContent.trim()).toBe(plain);
    }
  );

  it('leaves lines that take no cross as they were', () => {
    const wrapper = mount(OfficeLeader, {
      props: { line: line('Let us bless the Lord.') },
    });
    expect(wrapper.find('.sign-of-the-cross').exists()).toBe(false);
    expect(wrapper.text()).toBe('Let us bless the Lord.');
  });
});

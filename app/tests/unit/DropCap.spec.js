import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  makeRoomBesideInitials,
  markDropCap,
  officeDropCapLines,
  officePsalmOpenings,
} from '@/helpers/dropCap';

function parse(html) {
  const element = document.createElement('div');
  element.innerHTML = html;
  return element;
}

describe('markDropCap', () => {
  it('marks the opening paragraph and hides its chapter number', () => {
    const html =
      '<div class="passage"><h3>Judgment</h3>' +
      '<p><span class="text"><span class="chapternum">59 </span>Behold, the LORD</span></p>' +
      '<p><sup class="versenum">2 </sup>But your iniquities</p></div>';
    const result = parse(markDropCap(html));
    const [first, second] = result.querySelectorAll('p');
    expect(first.classList.contains('drop-cap')).toBe(true);
    expect(
      first.querySelector('.chapternum').classList.contains('drop-cap-number')
    ).toBe(true);
    expect(second.classList.contains('drop-cap')).toBe(false);
    expect(
      second.querySelector('.versenum').classList.contains('drop-cap-number')
    ).toBe(false);
    // The words are untouched, so the audio player still finds them.
    expect(result.textContent).toBe(parse(html).textContent);
  });

  it('skips empty paragraphs and the audio marker before the text', () => {
    const html =
      '<p></p> <p> </p><span data-line-id="a"></span>' +
      '<p><span class="cc vnumVis">1</span>Love righteousness</p>';
    const result = parse(markDropCap(html));
    const paragraph = result.querySelector('.drop-cap');
    expect(paragraph.textContent).toBe('1Love righteousness');
    expect(result.querySelector('.vnumVis').classList).toContain(
      'drop-cap-number'
    );
  });

  it('keeps a verse number that follows the first word', () => {
    const html = '<p>Then <sup class="verse-num">2</sup>he said</p><p>More</p>';
    const result = parse(markDropCap(html));
    expect(result.querySelector('p').classList).toContain('drop-cap');
    expect(result.querySelector('.drop-cap-number')).toBeNull();
  });

  it('opens each psalm on the Readings page with a drop cap', () => {
    const psalm = (number) =>
      `<div class='psalm'><h3>${number}</h3>` +
      `<p class='hanging-indent'><sup class='versenum'>1</sup> Behold now *</p>` +
      `<p class='indent'>all you servants</p>` +
      `<p class='hanging-indent'><sup class='versenum'>2</sup> Lift up *</p></div>`;
    const result = parse(markDropCap(psalm(134) + psalm(135)));
    const opened = result.querySelectorAll('.drop-cap');
    expect(opened).toHaveLength(2);
    opened.forEach((paragraph) => {
      expect(paragraph.querySelector('.versenum').classList).toContain(
        'drop-cap-number'
      );
    });
    expect(result.querySelectorAll('.drop-cap-number')).toHaveLength(2);
    expect(result.querySelectorAll('.drop-cap--woodcut')).toHaveLength(2);
  });

  it('gives a reading the Lombardic initial, not the woodcut one', () => {
    const result = parse(markDropCap('<p>In the beginning</p>'));
    expect(result.querySelector('p').classList).toContain('drop-cap');
    expect(result.querySelector('.drop-cap--woodcut')).toBeNull();
  });

  it('sets a short reading given as bare text as a paragraph', () => {
    const result = parse(
      markDropCap(
        "<span data-line-id='x'></span>Jesus said, “Now is the judgment of this world”"
      )
    );
    const paragraph = result.querySelector('p.drop-cap');
    expect(paragraph.textContent).toBe(
      'Jesus said, “Now is the judgment of this world”'
    );
    expect(result.querySelector('[data-line-id]')).not.toBeNull();
  });

  it('leaves text without paragraphs alone', () => {
    const iframe =
      '<iframe src="https://www.esv.org/audio-player/John%201"></iframe>';
    expect(markDropCap(iframe)).toBe(iframe);
    expect(markDropCap('')).toBe('');
    expect(markDropCap(null)).toBeNull();
  });
});

describe('officeDropCapLines', () => {
  const verse = (
    content,
    line_type = 'leader',
    indented = 'hangingIndent'
  ) => ({
    content,
    line_type,
    indented,
  });

  it("marks the first half-verse after each psalm's heading", () => {
    const lines = [
      { content: 'The Psalms', line_type: 'heading' },
      { content: 'Thirty Day Cycle', line_type: 'subheading' },
      { content: 'Psalm 30', line_type: 'heading' },
      { content: 'Exaltabo te, Domine', line_type: 'subheading' },
      verse('I will magnify you *'),
      verse('for you have lifted me up', 'leader', 'indent'),
      verse('O Lord my God *', 'congregation'),
      { content: 'Psalm 31', line_type: 'heading' },
      { content: 'In te, Domine, speravi', line_type: 'subheading' },
      verse('In you, O Lord *'),
      verse('let me never be put to confusion', 'leader', 'indent'),
      verse('Bow down your ear to me *', 'congregation'),
    ];
    expect([...officeDropCapLines(lines)]).toEqual([4, 9]);
  });

  it('marks each Gloria Patri, in each language', () => {
    const lines = [
      { content: 'Psalm 134', line_type: 'heading' },
      verse('Behold now *'),
      { content: '', line_type: 'spacer' },
      verse(
        'Glory be to the Father, and to the Son, and to the Holy Spirit; *',
        'congregation'
      ),
      verse('as it was in the beginning', 'congregation', 'indent'),
      verse('Gloria al Padre, al Hijo y al Espíritu Santo; *', 'congregation'),
      verse('但願榮耀歸於聖父、聖子、聖靈；*', 'congregation'),
    ];
    expect([...officeDropCapLines(lines)]).toEqual([1, 3, 5, 6]);
    // Only the psalm takes a woodcut initial; the Gloria Patri keeps the
    // Lombardic one.
    expect([...officePsalmOpenings(lines)]).toEqual([1]);
  });

  it('leaves the versicle "Glory be to the Father" plain', () => {
    const lines = [
      {
        content:
          'Glory be to the Father, and to the Son, and to the Holy Spirit;',
        line_type: 'leader_dialogue',
      },
    ];
    expect(officeDropCapLines(lines).size).toBe(0);
  });

  it('marks psalm headings in Spanish and Chinese', () => {
    const lines = [
      { content: 'Salmo 23', line_type: 'heading' },
      verse('El Señor es mi pastor *'),
      { content: '詩篇 23', line_type: 'heading' },
      verse('耶和華是我的牧者 *'),
    ];
    expect([...officeDropCapLines(lines)]).toEqual([1, 3]);
  });

  it('marks the lines the server flags', () => {
    const lines = [
      { content: "The Apostles' Creed", line_type: 'heading' },
      {
        content: 'I believe in God, the Father almighty,',
        line_type: 'congregation',
        indented: 'hangingIndent',
        drop_cap: true,
      },
      { content: 'Collect of the Day', line_type: 'heading' },
      { content: 'Almighty God', line_type: 'leader', drop_cap: true },
      {
        content: 'O Lord, open our lips;',
        line_type: 'leader_dialogue',
        drop_cap: true,
      },
      {
        content: 'And our mouth shall proclaim your praise.',
        line_type: 'congregation_dialogue',
      },
      { content: 'All stand.', line_type: 'rubric', drop_cap: true },
    ];
    expect([...officeDropCapLines(lines)]).toEqual([1, 3, 4]);
  });

  it('leaves other offices alone', () => {
    const lines = [
      { content: 'The Collect of the Day', line_type: 'heading' },
      verse('Almighty God *'),
    ];
    expect(officeDropCapLines(lines).size).toBe(0);
    expect(officeDropCapLines(undefined).size).toBe(0);
  });
});

describe('makeRoomBesideInitials', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete window.Range.prototype.getBoundingClientRect;
  });

  // Each paragraph says where it sits (data-top) and where its text starts
  // (data-left); characters are 10px wide.
  function layout(initialLetter = '3') {
    const root = parse(
      '<p class="drop-cap" data-top="0" data-left="0">O come, let us sing</p>' +
        '<p data-top="20" data-left="40">let us heartily rejoice</p>' +
        '<p data-top="40" data-left="0" data-padding="15px">Let us come before him</p>' +
        '<p data-top="60" data-left="0">and show ourselves glad</p>'
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function () {
        return { top: Number(this.dataset.top), height: 20 };
      }
    );
    window.Range.prototype.getBoundingClientRect = function () {
      const paragraph = this.startContainer.parentElement;
      return { left: Number(paragraph.dataset.left) + this.startOffset * 10 };
    };
    const real = window.getComputedStyle;
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, pseudo) =>
      pseudo === '::first-letter'
        ? { initialLetter: initialLetter }
        : {
            ...real(el),
            lineHeight: '20px',
            paddingInlineStart: el.dataset.padding || '0px',
          }
    );
    return root;
  }

  it('moves the lines beside a three-line initial to its text', () => {
    const root = layout();
    makeRoomBesideInitials(root);
    const [, second, third, fourth] = root.querySelectorAll('p');
    // "come" starts at 20px: the indented line is already past it.
    expect(second.style.textIndent).toBe('');
    // Its hanging indent goes; were it still short (as here, where nothing
    // reflows), padding is added to its own 15px.
    expect(third.style.textIndent).toBe('0px');
    expect(third.style.paddingInlineStart).toBe('35px');
    expect(fourth.style.textIndent).toBe('');
  });

  it('undoes its room when the initial is floated instead', () => {
    const root = layout();
    makeRoomBesideInitials(root);
    vi.restoreAllMocks();
    layout('normal');
    makeRoomBesideInitials(root);
    const third = root.querySelectorAll('p')[2];
    expect(third.style.paddingInlineStart).toBe('');
    expect(third.style.textIndent).toBe('');
  });
});

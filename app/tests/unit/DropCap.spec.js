import { afterEach, describe, expect, it, vi } from 'vitest';
import { displayState } from '@/helpers/displayPreferences';
import {
  keepRoomBesideInitials,
  makeRoomBesideInitials,
  markDropCap,
  officeDropCapLines,
  officePsalmOpenings,
  officeWoodcutLines,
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
    expect(second.classList).toContain('drop-cap--lombardic');
    expect(
      second.querySelector('.versenum').classList.contains('drop-cap-number')
    ).toBe(true);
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

  it('opens a reading with a woodcut initial', () => {
    const result = parse(markDropCap('<p>In the beginning</p>'));
    expect(result.querySelector('p').classList).toContain('drop-cap');
    expect(result.querySelector('p').classList).toContain('drop-cap--woodcut');
  });

  it('marks later reading paragraphs with Lombardic initials after verse numbers', () => {
    const html =
      '<p><sup class="versenum">1 </sup>In the beginning</p>' +
      '<p><sup class="versenum">2 </sup>But the earth was formless</p>';
    const result = parse(markDropCap(html));
    const [first, second] = result.querySelectorAll('p');
    expect(first.classList).toContain('drop-cap--woodcut');
    expect(second.classList).toContain('drop-cap--lombardic');
    expect(second.querySelector('.versenum').classList).toContain(
      'drop-cap-number'
    );
    expect(result.textContent).toBe(parse(html).textContent);
  });

  it('opens a reading set as poetry, which has no paragraphs', () => {
    const result = parse(
      markDropCap(
        '<span></span><div class="block-indent"><div class="poetry">' +
          '<sup class="verse-num">1</sup> <span class="line">But the souls' +
          ' of the righteous</span><br/></div></div>'
      )
    );
    const poetry = result.querySelector('.poetry');
    expect(poetry.classList).toContain('drop-cap--woodcut');
    expect(result.querySelector('.verse-num').classList).toContain(
      'drop-cap-number'
    );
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

  it.each([
    ['<p>"Behold, I send</p>', '"', 'Behold, I send'],
    ['<p>“‘Behold, I send</p>', '“‘', 'Behold, I send'],
    ['<p>“ ‘Behold, I send</p>', '“‘', 'Behold, I send'],
    ['<p>(Now the man Moses</p>', '(', 'Now the man Moses'],
    ['<p>¿Quién subirá</p>', '¿', 'Quién subirá'],
    ['<p>「你們來看</p>', '「', '你們來看'],
    // The mark apart from the words, as in the red-letter ESV.
    ['<p>“<span class="woc">Let not</span></p>', '“', 'Let not'],
    [
      '<p><sup class="versenum">3 </sup>“<b>Blessed are</b></p>',
      '“',
      'Blessed are',
    ],
  ])('sets aside the marks that open %s', (html, mark, words) => {
    const result = parse(markDropCap(html));
    const paragraph = result.querySelector('p');
    expect(paragraph.classList).toContain('drop-cap--woodcut');
    expect(paragraph.dataset.openingQuote).toBe(mark);
    expect(result.textContent).toBe(parse(html).textContent);
    result
      .querySelectorAll('.drop-cap-quote, .drop-cap-number')
      .forEach((hidden) => hidden.remove());
    expect(result.textContent).toBe(words);
  });

  it('sets aside the quotation mark of a later paragraph', () => {
    const result = parse(
      markDropCap('<p>And he said,</p><p>“Who are you?” And she said</p>')
    );
    const [first, second] = result.querySelectorAll('p');
    expect(first.dataset.openingQuote).toBeUndefined();
    expect(second.classList).toContain('drop-cap--lombardic');
    expect(second.dataset.openingQuote).toBe('“');
    // Only the opening mark: the closing one stays in the text.
    expect(second.querySelectorAll('.drop-cap-quote')).toHaveLength(1);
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

describe('officeWoodcutLines', () => {
  const verse = (content) => ({
    content,
    line_type: 'congregation',
    indented: 'hangingIndent',
  });
  const heading = (content) => ({ content, line_type: 'heading' });
  const rubric = (content) => ({ content, line_type: 'rubric' });
  const leader = (content, indented = false) => ({
    content,
    line_type: 'leader',
    indented,
  });
  const people = (content, indented = false) => ({
    content,
    line_type: 'congregation',
    indented,
  });
  const versicle = (content) => ({ content, line_type: 'leader_dialogue' });
  const response = (content) => ({
    content,
    line_type: 'congregation_dialogue',
  });
  // A module whose openings are the lines at `openings`.
  const module = (name, lines, openings) => ({
    name,
    lines,
    openings: new Set(openings),
  });
  const woodcuts = (modules) =>
    officeWoodcutLines(modules).map((set) => [...set].sort((a, b) => a - b));

  it('opens each psalm, canticle and creed with a woodcut', () => {
    expect(
      woodcuts([
        module(
          'Psalms',
          [heading('Psalm 23'), verse('The Lord is my shepherd; *')],
          [1]
        ),
        module(
          'Invitatory',
          [
            heading('Venite'),
            leader('Our King and Savior now draws near:'),
            verse('O come, let us sing unto the Lord; *'),
            verse('Glory be to the Father, and to the Son, *'),
          ],
          [2, 3]
        ),
        module(
          'Second Canticle',
          [heading('Benedictus'), verse('Blessed be the Lord *')],
          [1]
        ),
        module(
          "The Apostle's Creed",
          [heading("The Apostles' Creed"), people('I believe in God,')],
          [1]
        ),
      ])
    ).toEqual([[1], [2], [1], [1]]);
  });

  it('gives no woodcut to versicles, as in the Invitatory of Compline', () => {
    expect(
      woodcuts([
        module(
          'Invitatory',
          [
            heading('Invitatory'),
            versicle('O God, make speed to save us;'),
            response('O Lord, make haste to help us.'),
          ],
          [1]
        ),
      ])
    ).toEqual([[]]);
  });

  it('opens the confession itself, not the bidding or the absolution', () => {
    expect(
      woodcuts([
        module(
          'Confession of Sin',
          [
            heading('Confession of Sin'),
            leader('Dearly beloved, the Scriptures teach us'),
            people('Almighty and most merciful Father,', 'hangingIndent'),
            rubric('The Priest alone stands and says'),
            leader('Almighty God, the Father of our Lord Jesus Christ'),
          ],
          [1, 2, 4]
        ),
      ])
    ).toEqual([[2]]);
  });

  it('opens a short reading given as lines, but not one given as HTML', () => {
    expect(
      woodcuts([
        module(
          'Scripture',
          [
            heading('The Reading'),
            leader('You, O Lord, are in the midst of us'),
            versicle('The Word of the Lord'),
          ],
          [1, 2]
        ),
        module(
          'First Reading',
          [
            heading('The First Lesson'),
            { content: '<p>In the beginning</p>', line_type: 'html' },
          ],
          []
        ),
      ])
    ).toEqual([[1], []]);
  });

  it('gives one woodcut to prayers that follow one another', () => {
    expect(
      woodcuts([
        module(
          'The Prayers',
          [
            heading('The Prayers'),
            versicle('The Lord be with you.'),
            people('Our Father, who art in heaven,', 'hangingIndent'),
            heading('The Suffrages'),
            versicle('O Lord, show your mercy upon us;'),
          ],
          [1, 2, 4]
        ),
        module(
          'Collect(s) of the Day',
          [
            heading('Collect of the Day'),
            leader('O God, you led your holy apostles'),
            heading('Collect of the Day'),
            leader('O Lord Jesus Christ, you sent your messengers'),
          ],
          [1, 3]
        ),
        module(
          'Additional Collects',
          [heading('A Collect for Endurance'), leader('Almighty God, whose')],
          [1]
        ),
        module(
          'Intercessions, Thanksgivings, and Praise',
          [heading('Intercessions'), rubric('The Officiant may invite')],
          []
        ),
        module(
          'Final Prayers',
          [
            heading('The General Thanksgiving'),
            people('Almighty God, Father of all mercies,', 'hangingIndent'),
            heading('A Prayer of St. John Chrysostom'),
            leader('Almighty God, you have given us grace'),
          ],
          [1, 3]
        ),
      ])
    ).toEqual([[2], [1], [], [], [1]]);
  });

  it('ends a run of prayers at versicles that open nothing', () => {
    // Compline: the versicles after the Lord's Prayer are not an opening.
    expect(
      woodcuts([
        module(
          'Prayers',
          [
            heading('The Prayers'),
            people('Our Father, who art in heaven,', 'hangingIndent'),
            versicle('O Lord, hear our prayer'),
            response('And let our cry come to you.'),
            leader('Lighten our darkness, we beseech you, O Lord;'),
            leader('Be present, O merciful God, and protect us'),
          ],
          [1, 4, 5]
        ),
      ])
    ).toEqual([[1, 4]]);
  });

  it('starts a new run of prayers after versicles', () => {
    expect(
      woodcuts([
        module(
          'Prayers',
          [
            heading('The Prayers'),
            people('Our Father, who art in heaven,', 'hangingIndent'),
            versicle('O Lord, hear our prayer'),
            response('And let our cry come to you.'),
            leader('Lighten our darkness, we beseech you, O Lord;'),
            leader('Be present, O merciful God, and protect us'),
          ],
          [1, 2, 4, 5]
        ),
      ])
    ).toEqual([[1, 4]]);
  });

  it('leaves the opening sentence, the Gloria Patri and the dismissal', () => {
    expect(
      woodcuts([
        module(
          'Opening Sentence',
          [heading('Opening Sentence'), leader('The Lord is in his holy')],
          [1]
        ),
        module(
          'First Canticle',
          [
            heading('Te Deum'),
            verse('Glory be to the Father, and to the Son, *'),
          ],
          [1]
        ),
        module(
          'Dismissal',
          [heading('Dismissal'), versicle('Let us bless the Lord.')],
          [1]
        ),
      ])
    ).toEqual([[], [], []]);
    expect(officeWoodcutLines(undefined)).toEqual([]);
  });
});

describe('makeRoomBesideInitials', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    delete window.Range.prototype.getBoundingClientRect;
    delete window.Range.prototype.getClientRects;
  });

  // Each paragraph says where it sits (data-top) and where its text starts
  // (data-left); characters are 10px wide.
  function layout(
    initialLetter = '3',
    opening = '<p class="drop-cap" data-top="0" data-left="0">O come, let us sing</p>'
  ) {
    const root = parse(
      opening +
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
      const paragraph = this.startContainer.parentElement.closest('p');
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

  it('leaves a line that begins below the initial and runs over pages', () => {
    const root = layout();
    const third = root.querySelectorAll('p')[2];
    // Its bounding box, from the top of the page, says 40.
    third.getClientRects = () => [
      { top: 60, height: 20 },
      { top: 0, height: 80 },
    ];
    makeRoomBesideInitials(root);
    expect(third.style.textIndent).toBe('');
    expect(third.style.paddingInlineStart).toBe('');
  });

  it('measures from the first word, past a cross before the initial', () => {
    const root = layout(
      '3',
      '<p class="drop-cap" data-top="0" data-left="0">' +
        '<span role="img" aria-label="sign of the cross">✠</span>' +
        'O come, let us sing</p>'
    );
    makeRoomBesideInitials(root);
    const third = root.querySelectorAll('p')[2];
    expect(third.style.textIndent).toBe('0px');
    expect(third.style.paddingInlineStart).toBe('35px');
  });

  it('measures from the first word, past a quotation mark set aside', () => {
    const root = layout(
      '3',
      '<p class="drop-cap" data-top="0" data-left="0" data-opening-quote="“">' +
        '<span class="drop-cap-quote">“</span>O come, let us sing</p>'
    );
    makeRoomBesideInitials(root);
    const third = root.querySelectorAll('p')[2];
    expect(third.style.textIndent).toBe('0px');
    expect(third.style.paddingInlineStart).toBe('35px');
  });

  it('measures a line from its first word, past a hidden verse number', () => {
    const root = layout();
    const third = root.querySelectorAll('p')[2];
    third.insertAdjacentHTML(
      'afterbegin',
      '<sup class="verse-number" hidden>3 </sup>'
    );
    // The hidden number is not drawn: it has no box, and its rectangle
    // would put it at the window's left edge, far short of the text.
    window.Range.prototype.getClientRects = function () {
      return this.startContainer.parentElement.closest('[hidden]') ? [] : [{}];
    };
    const drawn = window.Range.prototype.getBoundingClientRect;
    window.Range.prototype.getBoundingClientRect = function () {
      if (this.startContainer.parentElement.closest('[hidden]')) {
        return { left: -1000 };
      }
      return drawn.call(this);
    };
    makeRoomBesideInitials(root);
    expect(third.style.textIndent).toBe('0px');
    expect(third.style.paddingInlineStart).toBe('35px');
  });

  it('keeps the halves of a verse together where a painted initial ends', () => {
    const verse = (left, second) =>
      `<p class="hangingIndent" data-left="${left}">I will lift up my eyes *</p>` +
      `<p class="indent" data-left="${second}">from whence comes my help?</p>`;
    const root = parse(
      `<div class="beside-initial">${verse(100, 100)}${verse(100, 0)}${verse(0, 0)}</div>`
    );
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(
      function () {
        return { left: Number(this.dataset.left) };
      }
    );
    makeRoomBesideInitials(root);
    const paddings = [...root.querySelectorAll('.indent')].map(
      (half) => half.style.paddingInlineStart
    );
    expect(paddings).toEqual(['', '100px', '']);
  });

  it("loads the initials' typefaces only for those who use them", () => {
    const load = vi.fn(() => Promise.resolve([]));
    const fonts = Object.getOwnPropertyDescriptor(document, 'fonts');
    Object.defineProperty(document, 'fonts', {
      configurable: true,
      value: { ready: Promise.resolve(), load },
    });
    try {
      keepRoomBesideInitials(layout()).stop();
      expect(load).not.toHaveBeenCalled();
      displayState.dropCaps = true;
      vi.restoreAllMocks();
      keepRoomBesideInitials(layout()).stop();
      expect(load.mock.calls).toEqual([
        ['1em "Junicode Lombardic"'],
        ['1em "Shaw Woodcut"'],
      ]);
    } finally {
      displayState.dropCaps = false;
      if (fonts) Object.defineProperty(document, 'fonts', fonts);
      else delete document.fonts;
    }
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

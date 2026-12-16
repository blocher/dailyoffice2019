import { describe, expect, it } from 'vitest';
import { markDropCap } from '@/helpers/dropCap';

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
    const html =
      '<p>Then <sup class="verse-num">2</sup>he said</p><p>More</p>';
    const result = parse(markDropCap(html));
    expect(result.querySelector('p').classList).toContain('drop-cap');
    expect(result.querySelector('.drop-cap-number')).toBeNull();
  });

  it('leaves psalms and text without paragraphs alone', () => {
    const psalm =
      "<div class='psalm'><p class='hanging-indent'><sup class='versenum'>1</sup> Behold now</p></div>";
    const iframe = '<iframe src="https://www.esv.org/audio-player/John%201"></iframe>';
    expect(markDropCap(psalm)).toBe(psalm);
    expect(markDropCap(iframe)).toBe(iframe);
    expect(markDropCap('')).toBe('');
    expect(markDropCap(null)).toBeNull();
  });
});

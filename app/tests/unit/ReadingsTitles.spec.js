import { afterEach, describe, expect, it } from 'vitest';
import { nextTick } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import BookReader from '@/components/BookReader.vue';
import Readings from '@/views/Readings.vue';

// The API marks up some holy days' names, such as the O Antiphons.
const ANTIPHON =
  'Wednesday after the Fourth Sunday in Advent <em>(O Virgo Virginum / O Virgin of Virgins)</em>';
const ANTIPHON_WORDS =
  'Wednesday after the Fourth Sunday in Advent (O Virgo Virginum / O Virgin of Virgins)';

const { serviceTitle, audioTitle } = Readings.computed;
const titleOf = (service) => serviceTitle.call({ service });
const audioTitleOf = (service) =>
  audioTitle.call({ serviceTitle: titleOf(service) });

let wrapper;
afterEach(() => {
  wrapper?.unmount();
  delete window.Range.prototype.getClientRects;
});

describe('the title of the readings', () => {
  it('keeps the emphasis in a name, and nothing else', () => {
    expect(titleOf(ANTIPHON).title).toBe(ANTIPHON);
    expect(
      titleOf('Thomas <img src="x" onerror="alert(1)"><em id="a">Ap.</em>')
        .title
    ).toBe('Thomas <em>Ap.</em>');
  });

  it('sets the occasion beneath the service', () => {
    expect(titleOf(`Evening Prayer (${ANTIPHON})`)).toEqual({
      title: 'Evening Prayer',
      subtitle: ANTIPHON,
    });
  });

  it('names the audio in plain words', () => {
    expect(audioTitleOf(ANTIPHON)).toBe(`Readings for ${ANTIPHON_WORDS}`);
    expect(audioTitleOf('Philip & James')).toBe('Readings for Philip & James');
    expect(audioTitleOf('')).toBe('Readings for the day');
  });

  it('is shown as HTML on the title page of the book view, and in plain words elsewhere', async () => {
    // jsdom has no layout.
    window.Range.prototype.getClientRects = () => [];
    wrapper = mount(BookReader, {
      props: { open: true, title: ANTIPHON },
      global: { stubs: { teleport: true, transition: true, UiSheet: true } },
      slots: { default: '<p>The Word of the Lord.</p>' },
    });
    await nextTick();
    await flushPromises();
    expect(wrapper.find('.reader-title__name em').text()).toBe(
      '(O Virgo Virginum / O Virgin of Virgins)'
    );
    expect(wrapper.find('[role="dialog"]').attributes('aria-label')).toBe(
      `${ANTIPHON_WORDS} — book view`
    );
    expect(wrapper.find('.reader__bar-title').text()).toBe(ANTIPHON_WORDS);
    expect(wrapper.find('.reader__section').text()).toBe(ANTIPHON_WORDS);
  });
});

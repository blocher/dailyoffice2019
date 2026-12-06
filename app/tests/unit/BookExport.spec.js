import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { createStore } from 'vuex';
import axios from 'axios';
import BookExport from '../../src/components/BookExport.vue';
import { DynamicStorage } from '../../src/helpers/storage';
import UiKit from '../../src/ui';

vi.mock('axios', () => ({ default: { post: vi.fn(), get: vi.fn() } }));

function render(online = true) {
  const store = createStore({
    state: {
      settings: { display_language: 'spanish', language_style: 'traditional' },
    },
  });
  return mount(BookExport, {
    props: { online },
    global: { plugins: [store, UiKit] },
  });
}

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it('exports the remaining days with saved settings and extra collects', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2028, 1, 29, 23, 30));
  vi.spyOn(DynamicStorage, 'getItem').mockResolvedValue(
    JSON.stringify({
      'Morning Prayer': ['3c12c173-74e3-45ce-953b-d6b9f698f556'],
    })
  );
  axios.post.mockResolvedValue({ data: { ticket: 'book-ticket', days: 307 } });
  axios.get.mockResolvedValue({
    data: { state: 'ready', filename: 'daily-office-2028.pdf' },
  });
  const wrapper = render();
  expect(wrapper.get('#book-kind').element.value).toBe('office');
  await wrapper.get('#book-offices').setValue('morning_evening');
  await wrapper.get('#book-range').setValue('remaining');
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(axios.post).toHaveBeenCalledWith(
    expect.stringContaining('api/v1/book_export'),
    expect.objectContaining({
      start: '2028-02-29',
      kind: 'office',
      scope: 'morning_evening',
      settings: { display_language: 'spanish', language_style: 'traditional' },
      collects: expect.objectContaining({
        morning_prayer: ['3c12c173-74e3-45ce-953b-d6b9f698f556'],
      }),
    }),
    expect.objectContaining({ signal: expect.any(AbortSignal) })
  );
  await vi.advanceTimersByTimeAsync(2000);
  expect(wrapper.get('a').attributes('href')).toContain(
    '/api/v1/book_export/book-ticket/pdf'
  );
  wrapper.unmount();
});

it('offers all three books and explains why export needs a connection', async () => {
  const wrapper = render(false);
  expect(
    wrapper.findAll('#book-kind option').map((option) => option.text())
  ).toEqual(['Daily Office', 'Family Prayer', 'Readings']);
  await wrapper.get('#book-kind').setValue('family');
  expect(wrapper.find('#book-offices').exists()).toBe(false);
  expect(wrapper.get('button[type="submit"]').attributes()).toHaveProperty(
    'disabled'
  );
  await wrapper.get('form').trigger('submit');
  expect(axios.post).not.toHaveBeenCalled();
  wrapper.unmount();
});

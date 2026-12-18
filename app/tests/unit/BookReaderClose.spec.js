import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import BookReader from '@/components/BookReader.vue';

function pointer(type, target, x, y = 300) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, {
    button: 0,
    pointerId: 1,
    pointerType: 'touch',
    clientX: x,
    clientY: y,
  });
  target.dispatchEvent(event);
}

describe('BookReader closing mid-gesture', () => {
  let wrapper;

  afterEach(() => {
    wrapper?.unmount();
    document.body.innerHTML = '';
  });

  it('lets go of a page turn when the reader closes under the finger', async () => {
    const errorHandler = vi.fn();
    wrapper = mount(BookReader, {
      attachTo: document.body,
      props: { open: true, title: 'Morning Prayer' },
      slots: { default: '<p>O Lord, open thou our lips.</p>' },
      global: {
        config: { errorHandler },
        stubs: { UiIcon: true, UiButton: true, UiSegmented: true, UiSheet: true },
      },
    });
    await nextTick();
    // A long office: several pages, so a swipe left starts a page turn.
    wrapper.vm.totalPages = 12;
    await nextTick();

    const stage = document.querySelector('.reader__stage');
    expect(stage).not.toBeNull();
    pointer('pointerdown', stage, 300);

    // The back button closes the reader while the finger is still down.
    // Its leave transition keeps the page, and these handlers, alive after
    // Vue has cleared the template refs.
    await wrapper.setProps({ open: false });
    pointer('pointermove', stage, 200);
    pointer('pointermove', stage, 150);
    pointer('pointerup', stage, 150);
    await nextTick();

    expect(errorHandler).not.toHaveBeenCalled();
  });
});

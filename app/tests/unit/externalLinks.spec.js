import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const platform = vi.hoisted(() => ({ name: 'ios' }));
const browser = vi.hoisted(() => ({ open: vi.fn() }));
const toast = vi.hoisted(() => ({ error: vi.fn() }));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => platform.name },
}));
vi.mock('@capacitor/browser', () => ({ Browser: browser }));
vi.mock('@/ui/feedback', () => ({ toast }));

import { openExternal } from '@/helpers/externalLinks';

describe('openExternal', () => {
  let assign;

  beforeEach(() => {
    vi.clearAllMocks();
    platform.name = 'ios';
    assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('opens web pages in the in-app browser', async () => {
    await openExternal('https://ko-fi.com/dailyoffice');
    expect(browser.open).toHaveBeenCalledWith({
      url: 'https://ko-fi.com/dailyoffice',
    });
    expect(assign).not.toHaveBeenCalled();
  });

  it('hands mailto: and webcal: links to the system in the apps', async () => {
    await openExternal('mailto:feedback@example.com');
    await openExternal('webcal://example.com/feed.ics');
    expect(browser.open).not.toHaveBeenCalled();
    expect(assign).toHaveBeenCalledWith('mailto:feedback@example.com');
    expect(assign).toHaveBeenCalledWith('webcal://example.com/feed.ics');
  });

  // BugSnag 6b10b83554bff5cb6a1316d9: an unhandled rejection from the plugin.
  it('falls back to the system when the in-app browser refuses', async () => {
    platform.name = 'android';
    browser.open.mockRejectedValueOnce(new Error('Unable to display URL'));
    await expect(
      openExternal('https://example.com/calendar.ics')
    ).resolves.toBeUndefined();
    expect(assign).toHaveBeenCalledWith('https://example.com/calendar.ics');
  });

  it('tells a web reader when the browser blocks the link', async () => {
    platform.name = 'web';
    browser.open.mockRejectedValueOnce(new Error('blocked'));
    await expect(openExternal('https://example.com')).resolves.toBeUndefined();
    expect(assign).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalled();
  });

  it('ignores an empty link', async () => {
    await openExternal('');
    expect(browser.open).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
});

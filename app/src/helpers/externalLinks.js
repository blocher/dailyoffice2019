/*
  Opening links outside the app
  =============================
  In the native apps, Browser.open() shows the page in an in-app browser
  (SFSafariViewController on iOS, Custom Tabs on Android). That browser
  rejects with "Unable to display URL" when:
    - the link isn't http(s) (mailto:, webcal:, …): iOS only shows web pages;
    - an in-app browser is already up (a quick double tap on iOS);
    - Android has no app to show it (ActivityNotFoundException).
  Left alone, that rejection went unhandled and the tap did nothing. Hand
  such links to the system instead: Capacitor passes a top-level navigation
  to a URL outside the app on to the OS (Safari, Mail, Calendar, …).
*/
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { toast } from '@/ui/feedback';

const WEB_PAGE = /^https?:\/\//i;

function handToSystem(url) {
  try {
    window.location.assign(url);
  } catch {
    toast.error('Couldn’t open that link.');
  }
}

export async function openExternal(url) {
  if (!url) return;
  const native = Capacitor.getPlatform() !== 'web';
  if (native && !WEB_PAGE.test(url)) {
    handToSystem(url);
    return;
  }
  try {
    await Browser.open({ url });
  } catch {
    if (native) {
      handToSystem(url);
    } else {
      toast.error('Couldn’t open that link. Your browser may have blocked it.');
    }
  }
}

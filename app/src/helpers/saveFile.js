/*
  Saving a file the app made
  ==========================
  In a browser, the file downloads. In the iOS and Android apps, it is
  written to the app's cache and handed to the share sheet, from which the
  reader can save it to Files, send it to the Kindle app, or email it.
*/
import { Capacitor } from '@capacitor/core';

function base64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return window.btoa(binary);
}

export async function saveFile(bytes, fileName, mimeType) {
  if (Capacitor.isNativePlatform()) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share'),
    ]);
    const written = await Filesystem.writeFile({
      path: fileName,
      data: base64(bytes),
      directory: Directory.Cache,
    });
    await Share.share({ title: fileName, files: [written.uri] });
    return;
  }
  const url = window.URL.createObjectURL(
    new window.Blob([bytes], { type: mimeType })
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 60000);
}

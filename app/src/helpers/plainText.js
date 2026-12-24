/*
  The words of a short piece of HTML, such as a holy day's name from the API,
  for places that show plain text: labels, title bars, the audio player.
*/
export function plainText(html) {
  const parser = new window.DOMParser();
  const page = parser.parseFromString(String(html || ''), 'text/html');
  return page.body.textContent.replace(/\s+/g, ' ').trim();
}

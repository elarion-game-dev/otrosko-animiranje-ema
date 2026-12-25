// The first lines of every page; the build puts them into the page itself, ahead of the styles. Until the first screen
// is up, the browser leaves out everything below it, the closed phone menu and the quick bar (.first in site.css):
// laying those out takes a phone longer than the first screen itself. site.js then adds them one at a time. When the
// visitor is quicker than that, or site.js is late, everything is there at once: on the first touch, key or scroll, or
// after two and a half seconds. An address with an anchor and a return to the page need the whole page from the start;
// so does a search result that points at a sentence ("#:~:text=…"), which browsers hide from location.hash.
{
  const root = document.documentElement;
  const arrival = performance.getEntriesByType('navigation')[0];
  if (!location.hash && !arrival?.name.includes('#') && (!arrival || arrival.type === 'navigate')) {
    root.classList.add('first');
    const all = () => root.classList.remove('first');
    for (const type of ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll', 'click']) addEventListener(type, all, { once: true, passive: true, capture: true });
    setTimeout(all, 2500);
  }
}

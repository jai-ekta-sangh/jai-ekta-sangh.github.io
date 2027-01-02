/* Store only an explicit UI language choice. Do not read/store account data. */
(() => {
  'use strict';
  const KEY = 'jai-ekta-sangh.ui-language';
  const allowed = value => value === 'hi' || value === 'en';
  function readPreference() {
    try {
      const value = localStorage.getItem(KEY);
      return allowed(value) ? value : null;
    } catch { return null; }
  }
  function savePreference(value) {
    if (!allowed(value)) return;
    try { localStorage.setItem(KEY, value); } catch { /* Switch still works. */ }
  }

  for (const link of document.querySelectorAll('a.language-switch[hreflang]')) {
    link.addEventListener('click', () => savePreference(link.getAttribute('hreflang')));
  }

  // Only apply the preference to the installed website app's launch page.
  // Normal browser URLs and deep links keep the language explicitly requested.
  const appMode = navigator.standalone === true ||
    (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches);
  const launchPage = location.pathname === '/' || location.pathname === '/index.html';
  if (appMode && launchPage && !location.search && !location.hash && readPreference() === 'en') {
    location.replace(new URL('index-en.html', location.href).href);
  }
})();

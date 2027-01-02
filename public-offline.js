(() => {
  'use strict';
  const notice = document.getElementById('offlineNotice');
  const cached = Boolean(document.querySelector('meta[name="offline-cache"][content="true"]'));
  const inputs = Array.from(document.querySelectorAll('#requestForm input, #requestForm select, #requestForm textarea, #requestForm button, .service-btn'));
  const initialDisabled = new WeakMap(inputs.map(control => [control, control.disabled]));
  function update() {
    const unavailable = cached || navigator.onLine === false;
    if (notice) notice.hidden = !unavailable;
    for (const control of inputs) control.disabled = unavailable || initialDisabled.get(control);
    if (unavailable) {
      const result = document.getElementById('requestResult');
      if (result) result.hidden = true;
    }
  }
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update();

  // Home page scripts already register the worker. Also support a direct public
  // FAQ, policy or install page visit. Never register from the customer portal.
  if (!document.getElementById('requestForm') && 'serviceWorker' in navigator && location.protocol.startsWith('http')) {
    window.addEventListener('load', () => navigator.serviceWorker.register('./sw.js').catch(() => {}));
  }
})();

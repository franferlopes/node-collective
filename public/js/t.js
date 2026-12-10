/* NODE first-party analytics: page views + clicks -> /api/t (see lib/analytics.js).
   No cookies, no personal data. Add data-track="Name" to any element to give it a clear label. */
(function () {
  if (navigator.doNotTrack === '1' || /^\/admin/.test(location.pathname)) return;
  function send(o) {
    o.p = location.pathname;
    var body = JSON.stringify(o);
    if (navigator.sendBeacon) navigator.sendBeacon('/api/t', body);
    else fetch('/api/t', { method: 'POST', body: body, keepalive: true });
  }
  // Embedded frames (e.g. the sonar viewer inside its page) send clicks only, so one visit is one view.
  if (window.top === window) send({ t: 'view', r: document.referrer });
  document.addEventListener('click', function (ev) {
    if (!ev.isTrusted) return; // ignore clicks fired by page code, count only real ones
    var el = ev.target.closest && ev.target.closest('[data-track], a[href], button');
    if (!el) return;
    var label = el.getAttribute('data-track') || el.getAttribute('aria-label') ||
      (el.textContent || '').replace(/\s+/g, ' ').trim() || el.getAttribute('title') || '';
    send({ t: 'click', l: label.slice(0, 120), h: el.getAttribute('href') || '' });
  }, true);
})();

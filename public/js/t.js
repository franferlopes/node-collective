/* NODE first-party analytics: page views + clicks -> /api/t (see lib/analytics.js).
   No cookies, no personal data; an anonymous visit count lives in localStorage (see footer note). Add data-track="Name" to any element to give it a clear label. */
(function () {
  if (navigator.doNotTrack === '1' || /^\/admin/.test(location.pathname)) return;
  // Tagged links: nodeengineering.club/?from=linkedin-namibia (utm_* works too).
  // Kept for this tab only, so clicks on later pages still count for that link.
  var q = new URLSearchParams(location.search);
  var tag = q.get('from') || q.get('utm_campaign') || q.get('utm_source') || '';
  try { if (tag) sessionStorage.setItem('node_from', tag); else tag = sessionStorage.getItem('node_from') || ''; } catch (e) {}
  function send(o) {
    o.p = location.pathname;
    if (tag) o.c = tag.slice(0, 60);
    var body = JSON.stringify(o);
    if (navigator.sendBeacon) navigator.sendBeacon('/api/t', body);
    else fetch('/api/t', { method: 'POST', body: body, keepalive: true });
  }
  // Embedded frames (e.g. the sonar viewer inside its page) send clicks only, so one visit is one view.
  // Anonymous visit counter kept in this browser only: { n: visits, d: last visit day }.
  // No ID, nothing personal; it only tells us new vs returning. Same day = same visit.
  function visitNumber() {
    try {
      var today = new Date().toISOString().slice(0, 10);
      var v = JSON.parse(localStorage.getItem('node_visits') || 'null') || { n: 0, d: '' };
      if (v.d !== today) { v.n = (v.n || 0) + 1; v.d = today; localStorage.setItem('node_visits', JSON.stringify(v)); }
      return v.n;
    } catch (e) { return 0; } // storage blocked (private mode etc.): unknown
  }
  // For page scripts (help.js): record a step that isn't a click, e.g. "Help form: started · ASKET".
  window.nodeTrack = function (label) { send({ t: 'click', l: String(label).slice(0, 120), h: '' }); };
  if (window.top === window) send({ t: 'view', r: document.referrer, v: visitNumber() });
  document.addEventListener('click', function (ev) {
    if (!ev.isTrusted) return; // ignore clicks fired by page code, count only real ones
    var el = ev.target.closest && ev.target.closest('[data-track], a[href], button');
    if (!el) return;
    var label = el.getAttribute('data-track') || el.getAttribute('aria-label') ||
      (el.textContent || '').replace(/\s+/g, ' ').trim() || el.getAttribute('title') || '';
    send({ t: 'click', l: label.slice(0, 120), h: el.getAttribute('href') || '' });
  }, true);
  // Support us: how far people get (scroll depth, the form, sending). Sent as clicks labelled
  // "Seen: ..." or "Support form: ..."; the dashboard keeps "Seen:" out of the click counts.
  if (location.pathname === '/support' && window.top === window) {
    var seen = {};
    var once = function (l) { if (!seen[l]) { seen[l] = 1; send({ t: 'click', l: l, h: '' }); } };
    var depth = function () {
      var h = document.documentElement.scrollHeight - window.innerHeight;
      var p = h <= 0 ? 100 : Math.round(window.scrollY / h * 100);
      [25, 50, 75, 100].forEach(function (m) { if (p >= m - 2) once('Seen: Support ' + m + '%'); });
    };
    window.addEventListener('scroll', depth, { passive: true });
    var form = document.querySelector('.contact-form'), done = document.querySelector('.contact-sent');
    if (done) once('Seen: Support message sent');
    var box = form || done;
    if (box && 'IntersectionObserver' in window) {
      new IntersectionObserver(function (es, o) {
        if (es.some(function (e) { return e.isIntersecting; })) { once('Seen: Support form'); o.disconnect(); }
      }, { threshold: 0.3 }).observe(box);
    }
    if (form) {
      form.addEventListener('focusin', function () { once('Support form: started'); });
      form.addEventListener('submit', function () { once('Support form: send'); }, true);
    }
    setTimeout(depth, 1500); // short screens: the whole page may already be in view
  }
})();

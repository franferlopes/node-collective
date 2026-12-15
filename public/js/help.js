/* "Help us" forms (partials/help-form.ejs): the dropdown under the three options on ASKET and Namibia,
   and the same form inside the sonar viewer's window (/help).
   - What people type is kept in their own browser (localStorage) until the message is sent,
     so closing the dropdown, switching option or leaving the page loses nothing. It is never sent before Send.
   - Sends to Web3Forms without leaving the page when a key is set, else opens the visitor's email app.
   - Tracked as "Help form: started|send|sent · <where>" (no form content), see /admin/stats. */
(function () {
  var DRAFT = 'node_help_draft', FIELDS = ['name', 'email', 'organisation', 'message'];
  var track = function (l) { if (window.nodeTrack) window.nodeTrack(l); };
  var load = function () { try { return JSON.parse(localStorage.getItem(DRAFT) || '{}') || {}; } catch (e) { return {}; } };
  var save = function (d) { try { localStorage.setItem(DRAFT, JSON.stringify(d)); } catch (e) {} };
  var clear = function () { try { localStorage.removeItem(DRAFT); } catch (e) {} };

  function wire(form) {
    var where = form.dataset.where || 'page', started = false;
    var d = load();
    FIELDS.forEach(function (f) { if (d[f] && form.elements[f]) form.elements[f].value = d[f]; });
    form.addEventListener('input', function () {
      var o = {}; FIELDS.forEach(function (f) { if (form.elements[f]) o[f] = form.elements[f].value; }); save(o);
    });
    form.addEventListener('focusin', function () { if (!started) { started = true; track('Help form: started · ' + where); } });
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var v = function (f) { return (form.elements[f] && form.elements[f].value || '').trim(); };
      var btn = form.querySelector('button[type=submit]'), err = form.querySelector('.help-form-err');
      track('Help form: send · ' + where);
      if (!form.dataset.key) { // no form service: hand it to the email app
        var body = v('message') + '\n\n' + v('name') + (v('organisation') ? ', ' + v('organisation') : '') + '\n' + v('email');
        (window.top || window).location.href = 'mailto:node.engineering.club@gmail.com?subject=' +
          encodeURIComponent(v('topic') + ': message from the website (' + where + ')') + '&body=' + encodeURIComponent(body);
        return;
      }
      btn.disabled = true; btn.textContent = 'Sending…'; err.hidden = true;
      fetch('https://api.web3forms.com/submit', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ access_key: form.dataset.key, subject: v('topic') + ': message from nodeengineering.club (' + where + ')',
          from_name: 'NODE website', name: v('name'), email: v('email'), organisation: v('organisation'), topic: v('topic'),
          message: v('message'), page: where })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j.success) throw new Error('not sent');
        clear(); form.reset(); form.classList.add('is-sent');
        form.querySelector('.help-form-done').hidden = false; track('Help form: sent · ' + where);
      }).catch(function () { err.hidden = false; }).then(function () { btn.disabled = false; btn.textContent = 'Send message'; });
    });
  }
  document.querySelectorAll('.help-form').forEach(wire);

  // Dropdown under the three options: one opens it, the same one closes it, another switches topic.
  // Scrolling back up past the section closes it; what was typed stays.
  document.querySelectorAll('.help-band').forEach(function (band) {
    var panel = band.querySelector('.help-panel'); if (!panel) return;
    var links = [].slice.call(band.querySelectorAll('.help-band-ways a')), open = null;
    var form = panel.querySelector('.help-form'), title = panel.querySelector('.help-panel-title');
    function close() {
      if (!open) return; open = null; panel.classList.remove('open'); panel.setAttribute('inert', '');
      links.forEach(function (a) { a.setAttribute('aria-expanded', 'false'); });
    }
    function show(a) {
      open = a; links.forEach(function (b) { b.setAttribute('aria-expanded', String(b === a)); });
      title.textContent = a.dataset.title; form.elements.topic.value = a.dataset.topic;
      if (form.classList.contains('is-sent')) { form.classList.remove('is-sent'); form.querySelector('.help-form-done').hidden = true; }
      panel.removeAttribute('inert'); panel.classList.add('open');
      setTimeout(function () {
        var r = panel.getBoundingClientRect();
        if (r.bottom > window.innerHeight) window.scrollBy({ top: Math.min(r.bottom - window.innerHeight + 24, r.top - 80), behavior: 'smooth' });
      }, 380);
    }
    links.forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); if (open === a) close(); else show(a); }); });
    panel.querySelector('.help-panel-x').addEventListener('click', function () { var a = open; close(); if (a) a.focus(); });
    band.addEventListener('keydown', function (e) { if (e.key === 'Escape' && open) { var a = open; close(); a.focus(); } });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) {
      es.forEach(function (en) { if (!en.isIntersecting && en.boundingClientRect.top > 0) close(); });
    }).observe(band);
  });
})();

/* ASKET in 3D. Units: millimetres. x forward, y up, z starboard.
   /asket/parts.bin holds the team's CAD (Saad's model of ASKET as used in Namibia, plus Max's printed boxes);
   box() below draws the electronics that are not modelled yet as simple shapes. */
(function () {
  var stage = document.getElementById('ask-stage'), canvas = document.getElementById('ask-canvas');
  if (!stage || !window.THREE) return;
  var INFO = JSON.parse(document.getElementById('ask-info').textContent);
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); }
  catch (e) { document.getElementById('ask-load').textContent = 'The 3D view needs WebGL. The full description is below.'; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
    var scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 50, 20000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a86, .55));
  [[1500, 2600, 1800, .6], [-2200, 1200, -1500, .25], [-600, -900, 2200, .12]].forEach(function (l) { var d = new THREE.DirectionalLight(0xffffff, l[3]); d.position.set(l[0], l[1], l[2]); scene.add(d); });
  var boat = new THREE.Group(); scene.add(boat);

  // how far each layer travels in the exploded view [x, y, z]
  var LAYERS = {
    mast: [0, 780, 0], lid: [0, 600, 0], radio: [80, 200, 0], brain: [0, 280, 0], brim: [0, 420, 0],
    energy: [-80, 170, 0], box: [0, 130, 0], hull: [0, -150, 0], sonar: [80, -280, 0], prop: [-120, -220, 0]
  };
  // part id -> [layer, category, colour, opacity]
  var PARTS = {
    hull: ['hull', 'hull', 0xa7b0ad, .42], box: ['box', 'hull', 0xb4b7b4], brim: ['brim', 'hull', 0x7a7a7a], lid: ['lid', 'hull', 0x4a4a4a], fittings: ['lid', 'hull', 0x2a2a2a],
    thrusters: ['prop', 'prop', 0x2b2b2b], mounts: ['prop', 'prop', 0x7a7a7a],
    power: ['radio', 'energy', 0x55564f],
    board: ['brain', 'ctrl', 0x2f6b4f], boardParts: ['brain', 'ctrl', 0x1c1c1c, 1, 'board'], boardMetal: ['brain', 'ctrl', 0xc9cbc9, 1, 'board'], boardGold: ['brain', 'ctrl', 0xd9a441, 1, 'board'],
    trays: ['brain', 'ctrl', 0x8f928f], plate: ['brain', 'ctrl', 0x8f928f, 1, 'trays'],
    sonar: ['sonar', 'eyes', 0x1f1f1f], sonarMount: ['sonar', 'eyes', 0x4a4a4a],
    tower: ['mast', 'comms', 0x1f1f1f], antennas: ['mast', 'comms', 0x3a3a3a], ethBox: ['radio', 'energy', 0xb5b8b5]
  };
  var NAME = {}, CAT = {};
  Object.keys(INFO).forEach(function (k) { INFO[k].parts.forEach(function (p) { NAME[p[0]] = p[1]; CAT[p[0]] = k; }); });
  var groups = {}, meshes = [], centres = {};
  Object.keys(LAYERS).forEach(function (k) { groups[k] = new THREE.Group(); boat.add(groups[k]); });
  function mat(c, o, flat) { return new THREE.MeshStandardMaterial({ color: c, roughness: .55, metalness: .08, side: THREE.DoubleSide, transparent: true, opacity: o || 1, flatShading: !!flat }); }
  function add(layer, comp, geo, m) {
    var x = new THREE.Mesh(geo, m); x.userData = { fn: CAT[comp], comp: comp, layer: layer, base: m.opacity }; groups[layer].add(x); meshes.push(x);
    geo.computeBoundingBox(); var b = geo.boundingBox.clone().applyMatrix4(x.matrix), c = centres[comp];
    centres[comp] = c ? c.union(b) : b; return x;
  }
  function box(layer, comp, sx, sy, sz, x, y, z, c) {
    var g = new THREE.BoxGeometry(sx, sy, sz); g.translate(x, y, z); return add(layer, comp, g, mat(c || 0x3a3a3a));
  }

  Promise.all([fetch('/asket/parts.json?v=6').then(function (r) { return r.json(); }), fetch('/asket/parts.bin?v=6').then(function (r) { return r.arrayBuffer(); })]).then(function (res) {
    var meta = res[0], bin = res[1];
    Object.keys(PARTS).forEach(function (id) {
      var m = meta[id], P = PARTS[id]; if (!m) return;
      var q = new Int16Array(bin, m.v, m.nv * 3), f = new Float32Array(q.length);
      for (var i = 0; i < q.length; i++) f[i] = q[i] / 20;
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(f, 3));
      if (m.n !== undefined) g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(bin, m.n, m.nv * 3), 3, true));
      g.setIndex(new THREE.BufferAttribute(m.w === 2 ? new Uint16Array(bin, m.i, m.ni) : new Uint32Array(bin, m.i, m.ni), 1));
      var mt = mat(P[2], P[3], m.n === undefined);
      if (id === 'hull') { mt.depthWrite = false; mt.roughness = .3; }
      var x = add(P[0], P[4] || id, g, mt); if (id === 'hull') x.renderOrder = 5;
    });
    build(); document.getElementById('ask-load').remove();
  }).catch(function (e) { console.error(e); document.getElementById('ask-load').textContent = 'The 3D model could not load.'; });

  function build() {
    // electronics not modelled yet, drawn as simple shapes inside the main box
    box('brain', 'jetson', 110, 62, 100, -354, -20, -17, 0x2a2a2a); for (var i = 0; i < 7; i++) box('brain', 'jetson', 6, 10, 90, -396 + i * 14, 14, -17, 0x444444);
    box('brain', 'pixhawk', 84, 16, 44, -107, -40, 0, 0xdadad6);
    makeLabels(); ready = true; kick();
  }

  // ---- state ----
  var ready = false, ex = 0, exTo = 0, sel = null, comp = null, hover = null, yaw = -.75, pitch = .32, yawTo = yaw, pitchTo = pitch, spin = !still, W = 0, H = 0, down = null, moved = 0;
  var orb = document.getElementById('ask-orb'), orbT = orb.querySelector('.ask-orb-t'), hoverCat = null, offX = 0, selK = 0, list = [].slice.call(document.querySelectorAll('.ask-list button'));
  var card = document.getElementById('ask-card'), tip = document.getElementById('ask-tip'), labels = {}, catLabels = {};
  // where the category labels point when nothing is selected: [component]
  var CAT_AT = { hull: 'hull', prop: 'thrusters', energy: 'power', ctrl: 'board', eyes: 'sonar', comms: 'tower' };
  // nudge a hotspot off a part's centre so it sits on its surface (mm, model axes)
  var HOT_OFF = { hull: [-380, 60, 300] };
  function label(text, fn) {
    var b = document.createElement('button'); b.className = 'ask-label'; b.type = 'button'; b.textContent = text; b.tabIndex = -1; b.setAttribute('aria-hidden', 'true');
    b.onclick = fn; stage.appendChild(b); return b;
  }
  function makeLabels() {
    Object.keys(NAME).forEach(function (c) { if (centres[c]) labels[c] = label(NAME[c], function () { pickPart(c); }); });
    Object.keys(CAT_AT).forEach(function (k) { var b = catLabels[k] = label(INFO[k].title, function () { pick(k); }); b.dataset.title = INFO[k].title; b.dataset.n = INFO[k].n || ''; b.onmouseenter = function () { hoverCat = k; kick(); }; b.onmouseleave = function () { hoverCat = null; kick(); }; });
  }
  // After someone has really explored (3 systems, or taken it apart and back), offer a way to help.
  var helpEl = document.getElementById('ask-help'), seenCats = {}, toggles = 0, helped = false;
  function maybeHelp() {
    if (helped || !helpEl || (Object.keys(seenCats).length < 3 && toggles < 2)) return;
    helped = true; helpEl.removeAttribute('tabindex'); stage.classList.add('helped');
  }
  if (helpEl) helpEl.onclick = function (e) {
    var t = document.getElementById('help-asket'); if (!t) return;
    e.preventDefault(); t.scrollIntoView({ behavior: still ? 'auto' : 'smooth' });
  };
  function setView(v) {
    toggles++; maybeHelp();
    exTo = v; orb.classList.remove('nudge'); orb.setAttribute('aria-pressed', String(!!v));
    orbT.textContent = v ? 'Put together' : 'Take apart'; orb.setAttribute('aria-label', v ? 'Put ASKET back together' : 'Take ASKET apart');
    orb.dataset.track = v ? 'ASKET: assembled view' : 'ASKET: exploded view'; // the tracker reads this before the click acts
    spin = false; kick();
  }
  orb.classList.add('nudge'); orb.onclick = function () { setView(exTo ? 0 : 1); };
  function pick(k, c) {
    sel = (sel === k && !c) ? null : k; comp = sel ? (c || null) : null;
    list.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.k === sel)); });
    stage.classList.toggle('has-card', !!sel);
    if (sel) {
      seenCats[sel] = 1; maybeHelp();
      var d = INFO[sel]; card.innerHTML = '';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'ask-x'; x.setAttribute('aria-label', 'Close'); x.textContent = '×'; x.onclick = function () { pick(sel); }; card.appendChild(x);
      var h = document.createElement('h2'); h.textContent = d.title; card.appendChild(h);
      var p = document.createElement('p'); p.textContent = d.text; card.appendChild(p);
      var ps = document.createElement('div'); ps.className = 'ask-parts';
      d.parts.forEach(function (q) {
        if (!centres[q[0]]) return;
        var b = document.createElement('button'); b.type = 'button'; b.textContent = q[1]; b.setAttribute('aria-pressed', String(q[0] === comp));
        b.onclick = function () { pickPart(comp === q[0] ? null : q[0], sel); }; ps.appendChild(b);
      });
      card.appendChild(ps);
      var dl = document.createElement('dl'); d.specs.forEach(function (s) { var r = document.createElement('div'), t = document.createElement('dt'), v = document.createElement('dd'); t.textContent = s[0]; v.textContent = s[1]; r.appendChild(t); r.appendChild(v); dl.appendChild(r); }); card.appendChild(dl);
      spin = false;
    }
    kick();
  }
  function pickPart(c, k) { if (!c) { comp = null; pick(k, null); sel = k; refreshParts(); return; } pick(CAT[c], c); }
  function refreshParts() {
    list.forEach(function (b) { b.setAttribute('aria-pressed', String(b.dataset.k === sel)); }); stage.classList.toggle('has-card', !!sel);
    [].forEach.call(card.querySelectorAll('.ask-parts button'), function (b, i) { var q = INFO[sel].parts.filter(function (p) { return centres[p[0]]; })[i]; b.setAttribute('aria-pressed', String(q && q[0] === comp)); }); kick();
  }
  list.forEach(function (b) { b.onclick = function () { pick(b.dataset.k); }; b.onmouseenter = function () { hoverCat = b.dataset.k; kick(); }; b.onmouseleave = function () { hoverCat = null; kick(); }; });

  // ---- pointer: drag to turn, hover to see a part, click to open it ----
  var ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  function hit(e) {
    var r = canvas.getBoundingClientRect(); mouse.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(mouse, cam);
    var hits = ray.intersectObjects(meshes.filter(function (m) { return m.material.opacity > .2; }));
    if (!hits.length) return null;
    // the hull is see-through, so anything behind it wins
    var h = hits.find(function (x) { return x.object.userData.comp !== 'hull'; }); return (h || hits[0]).object.userData.comp;
  }
  canvas.addEventListener('pointerdown', function (e) { down = [e.clientX, e.clientY, yawTo, pitchTo]; moved = 0; spin = false; if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', function (e) {
    if (down) {
      var dx = e.clientX - down[0], dy = e.clientY - down[1]; moved = Math.max(moved, Math.abs(dx) + Math.abs(dy)); yawTo = down[2] - dx * .006; if (e.pointerType === 'mouse') pitchTo = Math.max(-.35, Math.min(1.2, down[3] + dy * .004));
      setHover(null); kick(); return;
    }
    if (e.pointerType !== 'mouse' || !ready) return;
    var c = hit(e); setHover(c);
    if (c) { var r = stage.getBoundingClientRect(); tip.textContent = NAME[c] + '  ·  ' + INFO[CAT[c]].title; tip.style.transform = 'translate(' + (e.clientX - r.left + 14) + 'px,' + (e.clientY - r.top + 16) + 'px)'; }
  });
  canvas.addEventListener('pointerleave', function () { setHover(null); });
  function setHover(c) { if (c === hover) return; hover = c; tip.classList.toggle('on', !!c); canvas.classList.toggle('over', !!c); kick(); }
  function up(e) { if (down && moved < 6 && e.type === 'pointerup') { var c = hit(e); if (c && c === comp) pickPart(null, sel); else if (c) pick(CAT[c], c); else if (sel) pick(sel); } down = null; }
  ['pointerup', 'pointercancel'].forEach(function (t) { canvas.addEventListener(t, up); });
  function size() { W = stage.clientWidth; H = stage.clientHeight; renderer.setSize(W, H, false); cam.aspect = W / H; kick(); }
  addEventListener('resize', size);

  var raf = 0, last = 0, vis = true, v3 = new THREE.Vector3(), glow = new THREE.Color(0x3a3a3a), none = new THREE.Color(0); var ZOOM = { board: 1 }; // parts the camera flies to when picked (just the motherboard for now)
  var zK = 0, zD = 600, fT = new THREE.Vector3(0, 260, 0), fC = fT.clone();
  function kick() { if (!raf && vis) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  new IntersectionObserver(function (e) { vis = e[0].isIntersecting; kick(); }).observe(stage);
  function frame(now) {
    raf = 0; var dt = Math.min(.05, (now - last) / 1000); last = now; var k = still ? 1 : 1 - Math.exp(-dt * 6);
    ex += (exTo - ex) * k;
    if (spin) yawTo += dt * .16; yaw += (yawTo - yaw) * (still ? 1 : 1 - Math.exp(-dt * 10)); pitch += (pitchTo - pitch) * k;
    var s = ex * ex * (3 - 2 * ex);
    Object.keys(LAYERS).forEach(function (n) { groups[n].position.set(LAYERS[n][0] * s, LAYERS[n][1] * s, LAYERS[n][2] * s); });
    var busy = Math.abs(exTo - ex) > .001 || Math.abs(yawTo - yaw) > .001 || spin;
    meshes.forEach(function (m) {
      var u = m.userData, t = u.base;
      if (sel && u.fn !== sel) t = Math.min(u.base, .08); else if (comp && u.comp !== comp) t = u.base * .35;
      var o = m.material.opacity;
      if (Math.abs(t - o) > .004) { m.material.opacity = o + (t - o) * k; busy = true; } else m.material.opacity = t;
      if (u.comp !== 'hull') m.material.depthWrite = m.material.opacity > .6;
      m.material.emissive.copy((hover && u.comp === hover) || (!hover && hoverCat && u.fn === hoverCat) ? glow : none);
    });
    // frame the boat to the right of the side panel; pull back as it opens
    var wide = W > 820 || W > H * 1.3;
    var dist = wide ? Math.max(3700, 5200 / cam.aspect) * (1 + s * .55) : (2200 + 3900 * .5 / cam.aspect + s * 1500) * (1 + selK * .65), ty = 260 + s * 230;
    var ox = 0; // the boat always stays centred
    selK += ((sel ? 1 : 0) - selK) * k; if (Math.abs((sel ? 1 : 0) - selK) > .002) busy = true; if (Math.abs(ox - offX) > .5) { offX += (ox - offX) * k; busy = true; } else offX = ox;
    // a picked part: glide in and turn around it
    var zt = comp && ZOOM[comp] && centres[comp] ? 1 : 0;
    if (zt) {
      var B = centres[comp], g = groups[(meshes.find(function (m) { return m.userData.comp === comp; }) || {}).userData.layer];
      B.getCenter(fT); if (g) fT.add(g.position); B.getSize(v3);
      zD = Math.max(520, v3.length() * (wide ? 3.2 : 4.2));
    } else fT.set(0, ty, 0);
    var zk = still ? 1 : 1 - Math.exp(-dt * 4);
    zK += (zt - zK) * zk; if (Math.abs(zt - zK) > .002 || fC.distanceTo(fT) > .5) busy = true;
    fC.lerp(fT, zk); dist = dist + (zD - dist) * zK; // zD keeps the close-up distance, so zooming out runs at the same pace as zooming in
    if (wide) cam.setViewOffset(W, H, offX, 0, W, H); else cam.setViewOffset(W, H, 0, sel ? H * .14 : -H * .04, W, H);
    cam.position.set(fC.x + Math.cos(yaw) * Math.cos(pitch) * dist, fC.y + Math.sin(pitch) * dist, fC.z - Math.sin(yaw) * Math.cos(pitch) * dist); cam.lookAt(fC); cam.updateProjectionMatrix();
    renderer.render(scene, cam);
    // labels: the parts of the open category, or every category in the exploded view
    var pos = [];
    function place(b, c, on, dim, off) {
      var L = centres[c]; if (!L) return; L.getCenter(v3); if (off) { v3.x += off[0]; v3.y += off[1]; v3.z += off[2] * (Math.sin(yaw) > 0 ? -1 : 1); } /* sit on the side facing the camera */ var grp = groups[(meshes.find(function (m) { return m.userData.comp === c; }) || {}).userData.layer];
      if (grp) v3.add(grp.position); v3.project(cam);
      b.classList.toggle('on', ready && on); b.classList.toggle('dim', !!dim); if (on) pos.push({ b: b, x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H });
    }
    Object.keys(labels).forEach(function (c) { place(labels[c], c, !!sel && CAT[c] === sel, comp && comp !== c); });
    Object.keys(catLabels).forEach(function (n) {
      var b = catLabels[n], hot = s < .2; b.classList.toggle('hot', hot); var tx = hot ? b.dataset.n : b.dataset.title; if (b.textContent !== tx) b.textContent = tx;
      place(b, CAT_AT[n], !sel && (s > .8 || hot), false, hot && HOT_OFF[n]);
    });
    pos.sort(function (a, b) { return a.y - b.y; }).forEach(function (p, i, a) { if (i) p.y = Math.max(p.y, a[i - 1].y + 24); p.b.style.transform = 'translate(' + p.x + 'px,' + p.y + 'px) translateY(-50%)'; });
    if (busy && vis) raf = requestAnimationFrame(frame);
  }
  window._ask = { pick: pick, part: pickPart, view: setView, look: function (a, b) { yaw = yawTo = a; pitch = pitchTo = b; spin = false; kick(); } };
  size();
})();

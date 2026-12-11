/* ASKET exploded view. Units: millimetres. x forward, y up, z starboard.
   /asket/parts.bin holds the team's real CAD; box()/tube() below draw bought-in gear as simple shapes. */
(function () {
  var stage = document.getElementById('ask-stage'), wrap = document.getElementById('ask-wrap'), canvas = document.getElementById('ask-canvas');
  if (!stage || !window.THREE) return;
  var INFO = JSON.parse(document.getElementById('ask-info').textContent);
  var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true }); }
  catch (e) { document.getElementById('ask-load').textContent = 'The 3D view needs WebGL. The full description is below.'; return; }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  var scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, 50, 20000);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a8a86, .5));
  [[1500, 2600, 1800, .5], [-2000, 900, -1500, .22]].forEach(function (l) { var d = new THREE.DirectionalLight(0xffffff, l[3]); d.position.set(l[0], l[1], l[2]); scene.add(d); });
  var boat = new THREE.Group(); scene.add(boat);

  // lift = how far each layer travels when fully taken apart [x, y, z]
  var LAYERS = {
    mast: [0, 480, 0], lid: [0, 370, 0], radio: [60, 190, 0], brain: [0, 290, 0], brim: [0, 330, 0],
    energy: [-60, 170, 0], box: [0, 130, 0], hull: [0, -150, 0], sonar: [60, -260, 0], prop: [-110, -200, 0]
  };
  var groups = {}, meshes = [];
  Object.keys(LAYERS).forEach(function (k) { groups[k] = new THREE.Group(); boat.add(groups[k]); });
  function mat(c, o) { return new THREE.MeshStandardMaterial({ color: c, roughness: .62, metalness: .05, side: THREE.DoubleSide, transparent: true, opacity: o || 1, flatShading: true }); }
  function add(layer, fn, geo, m) { var x = new THREE.Mesh(geo, m); x.userData = { fn: fn, base: m.opacity, color: m.color.clone() }; groups[layer].add(x); meshes.push(x); return x; }
  function box(layer, fn, sx, sy, sz, x, y, z, c) { var b = add(layer, fn, new THREE.BoxGeometry(sx, sy, sz), mat(c || 0x3a3a3a)); b.position.set(x, y, z); return b; }
  function tube(layer, fn, a, b, r, c) {
    var A = new THREE.Vector3().fromArray(a), B = new THREE.Vector3().fromArray(b), d = B.clone().sub(A);
    var t = add(layer, fn, new THREE.CylinderGeometry(r, r, d.length(), 18), mat(c || 0x1f1f1f));
    t.position.copy(A).addScaledVector(d, .5); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return t;
  }

  Promise.all([fetch('/asket/parts.json?v=2').then(function (r) { return r.json(); }), fetch('/asket/parts.bin?v=2').then(function (r) { return r.arrayBuffer(); })]).then(function (res) {
    var meta = res[0], bin = res[1];
    function geo(n) {
      var m = meta[n], q = new Int16Array(bin, m.v, m.nv * 3), f = new Float32Array(q.length);
      for (var i = 0; i < q.length; i++) f[i] = q[i] / 20;
      var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(f, 3));
      if (m.ni) g.setIndex(new THREE.BufferAttribute(m.w === 2 ? new Uint16Array(bin, m.i, m.ni) : new Uint32Array(bin, m.i, m.ni), 1));
      return g;
    }
    // hull: translucent, like the real glass-fibre PETG print, with its contour lines
    var hm = mat(0x7c8582, .42); hm.flatShading = false; hm.depthWrite = false; hm.roughness = .35;
    var hg = geo('hull'); hg.computeVertexNormals(); add('hull', 'hull', hg, hm).renderOrder = 5;
    var lm = new THREE.LineBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: .3 });
    var hl = new THREE.LineSegments(geo('hullLines'), lm); hl.userData = { fn: 'hull', base: .3, color: lm.color.clone() }; groups.hull.add(hl); meshes.push(hl);
    [['lid', 'hull', 'lid', 0x4a4a4a], ['brim', 'hull', 'brim', 0x757575], ['box', 'hull', 'box', 0xa9aca9], ['mast', 'comms', 'tubes', 0x1f1f1f], ['mast', 'comms', 'joints', 0x757575],
      ['mast', 'comms', 'gnss', 0xdadad6], ['mast', 'eyes', 'cam', 0x555555], ['sonar', 'eyes', 'sonarMount', 0x4a4a4a], ['brain', 'brain', 'trays', 0x8f928f], ['energy', 'energy', 'power', 0x55564f],
      ['radio', 'comms', 'ethBox', 0xb5b8b5], ['prop', 'prop', 'mounts', 0x757575]].forEach(function (a) { add(a[0], a[1], geo(a[2]), mat(a[3])); });
    build(); document.getElementById('ask-load').remove();
  }).catch(function (e) { console.error(e); document.getElementById('ask-load').textContent = 'The 3D model could not load.'; });

  function build() {
    // bought-in gear, drawn as simple shapes: sonar, computer, motherboard, thrusters
    var so = box('sonar', 'eyes', 210, 46, 58, 300, -112, 88, 0x202020); so.rotation.x = .78;
    box('brain', 'brain', 110, 62, 100, -354, -20, -17, 0x2a2a2a); for (var i = 0; i < 7; i++) box('brain', 'brain', 6, 10, 90, -396 + i * 14, 14, -17, 0x444444);
    box('brain', 'brain', 130, 4, 100, -180, 62, 0, 0x2f6b4f); box('brain', 'brain', 40, 14, 30, -165, 71, 18, 0x1f1f1f);
    box('brain', 'brain', 84, 16, 44, -107, -40, 0, 0xdadad6);
    [-268, 268].forEach(function (z) {
      var ring = [[44, -30], [49, -30], [51, 0], [47, 30], [43, 30], [41, 0], [44, -30]].map(function (p) { return new THREE.Vector2(p[0], p[1]); });
      var g = new THREE.LatheGeometry(ring, 40); g.rotateZ(Math.PI / 2); var r = add('prop', 'prop', g, mat(0x2b2b2b)); r.position.set(-700, -140, z);
      tube('prop', 'prop', [-755, -140, z], [-650, -140, z], 19, 0x3a3a3a);
      for (var k = 0; k < 3; k++) { var b = box('prop', 'prop', 5, 58, 17, -700, -140, z, 0x8a8a8a); b.geometry.translate(0, 12, 0); b.rotation.x = k * Math.PI * 2 / 3; }
    });
    ready = true; kick();
  }

  // ---- state ----
  var ready = false, ex = 0, exTo = 0, sel = null, yaw = -.75, pitch = .32, yawTo = yaw, pitchTo = pitch, spin = !still, manual = null, W = 0, H = 0, down = null, moved = 0;
  var btn = document.getElementById('ask-explode'), chips = [].slice.call(document.querySelectorAll('.ask-chips button')), card = document.getElementById('ask-card');
  var LAB = { eyes: ['mast', [200, 310, -110]], comms: ['mast', [-204, 520, 0]], hull: ['hull', [735, 50, 0]], brain: ['brain', [-180, 64, 50]], energy: ['energy', [-640, 40, -120]], prop: ['prop', [-700, -140, 268]] }, labels = {};
  Object.keys(LAB).forEach(function (k) {
    var b = document.createElement('button'); b.className = 'ask-label'; b.type = 'button'; b.textContent = INFO[k].title; b.tabIndex = -1; b.setAttribute('aria-hidden', 'true');
    b.onclick = function () { pick(k); }; stage.appendChild(b); labels[k] = b;
  });
  function pick(k) {
    sel = sel === k ? null : k;
    chips.forEach(function (c) { c.setAttribute('aria-pressed', String(c.dataset.k === sel)); });
    stage.classList.toggle('has-card', !!sel);
    chips.forEach(function (c) { if (c.dataset.k === sel) c.parentNode.scrollTo({ left: c.offsetLeft - c.parentNode.offsetLeft - 40, behavior: 'smooth' }); });
    if (sel) {
      var d = INFO[sel]; card.innerHTML = '';
      var n = document.createElement('div'); n.className = 'ask-card-n'; n.textContent = d.n; card.appendChild(n);
      var h = document.createElement('h2'); h.textContent = d.title; card.appendChild(h);
      var p = document.createElement('p'); p.textContent = d.text; card.appendChild(p);
      var dl = document.createElement('dl'); d.specs.forEach(function (s) { var r = document.createElement('div'), t = document.createElement('dt'), v = document.createElement('dd'); t.textContent = s[0]; v.textContent = s[1]; r.appendChild(t); r.appendChild(v); dl.appendChild(r); }); card.appendChild(dl);
      if (exTo < .9) { manual = 1; sync(); }
      spin = false;
    }
    kick();
  }
  function sync() { var open = (manual === null ? scrollP() : manual) > .5; btn.textContent = open ? 'Put it back together' : 'Take it apart'; btn.setAttribute('aria-pressed', String(open)); }
  function scrollP() { var r = wrap.getBoundingClientRect(), t = r.height - stage.offsetHeight; return Math.max(0, Math.min(1, ((64 - r.top) / t - .06) / .72)); }
  chips.forEach(function (c) { c.onclick = function () { pick(c.dataset.k); }; });
  btn.onclick = function () { var open = (manual === null ? scrollP() : manual) > .5; manual = open ? 0 : 1; if (open && sel) pick(sel); sync(); kick(); };
  addEventListener('scroll', function () { if (manual !== null && Math.abs(scrollY - (kick.y || 0)) > 120) { manual = null; } if (manual === null) kick.y = scrollY; sync(); kick(); }, { passive: true });
  // a hard scroll stops once at the taken-apart view; a new scroll carries on
  function openY() { return wrap.getBoundingClientRect().top + scrollY - 64 + (wrap.offsetHeight - stage.offsetHeight) * .8; }
  var lastWheel = 0, held = false, holdAt = 0;
  addEventListener('wheel', function (e) {
    var now = performance.now(), fresh = now - lastWheel > 180; lastWheel = now;
    if (fresh || e.deltaY <= 0) held = false;
    if (e.ctrlKey || e.deltaY <= 0 || !e.cancelable) return;
    var d = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1), Y = openY();
    if (!held && scrollY < Y - 4 && scrollY + d >= Y) { held = true; holdAt = now; scrollTo(0, Y); }
    if (held && now - holdAt < 2500) e.preventDefault();
  }, { passive: false });
  canvas.addEventListener('pointerdown', function (e) { down = [e.clientX, e.clientY, yawTo, pitchTo]; moved = 0; spin = false; if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', function (e) { if (!down) return; var dx = e.clientX - down[0], dy = e.clientY - down[1]; moved = Math.max(moved, Math.abs(dx) + Math.abs(dy)); yawTo = down[2] - dx * .006; if (e.pointerType === 'mouse') pitchTo = Math.max(-.35, Math.min(1.2, down[3] + dy * .004)); kick(); });
  function up(e) { if (down && moved < 6 && e.type === 'pointerup') tap(e); down = null; }
  ['pointerup', 'pointercancel'].forEach(function (t) { canvas.addEventListener(t, up); });
  var ray = new THREE.Raycaster();
  function tap(e) {
    var r = canvas.getBoundingClientRect(); ray.setFromCamera({ x: (e.clientX - r.left) / r.width * 2 - 1, y: -(e.clientY - r.top) / r.height * 2 + 1 }, cam);
    var hits = ray.intersectObjects(meshes.filter(function (m) { return m.isMesh; })); if (!hits.length) { if (sel) pick(sel); return; }
    // the hull is see-through, so anything behind it wins
    var h = hits.find(function (x) { return x.object.material.depthWrite; }) || hits[0]; var k = h.object.userData.fn; if (k !== sel) pick(k);
  }
  function size() { W = stage.clientWidth; H = stage.clientHeight; renderer.setSize(W, H, false); cam.aspect = W / H; kick(); }
  addEventListener('resize', size);

  var raf = 0, last = 0, vis = true, v3 = new THREE.Vector3();
  function kick() { if (!raf && vis) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  new IntersectionObserver(function (e) { vis = e[0].isIntersecting; kick(); }).observe(stage);
  function frame(now) {
    raf = 0; var dt = Math.min(.05, (now - last) / 1000); last = now; var k = still ? 1 : 1 - Math.exp(-dt * 6);
    exTo = manual === null ? scrollP() : manual; ex += (exTo - ex) * k;
    if (spin) yawTo += dt * .16; yaw += (yawTo - yaw) * (still ? 1 : 1 - Math.exp(-dt * 10)); pitch += (pitchTo - pitch) * k;
    var s = ex * ex * (3 - 2 * ex);
    Object.keys(LAYERS).forEach(function (n) { groups[n].position.set(LAYERS[n][0] * s, LAYERS[n][1] * s, LAYERS[n][2] * s); });
    var busy = Math.abs(exTo - ex) > .001 || Math.abs(yawTo - yaw) > .001 || spin;
    meshes.forEach(function (m) {
      var u = m.userData, on = !sel || u.fn === sel, t = on ? u.base : Math.min(u.base, .1), o = m.material.opacity;
      if (Math.abs(t - o) > .004) { m.material.opacity = o + (t - o) * k; busy = true; } else m.material.opacity = t;
      if (u.fn !== 'hull' || u.base > .5) m.material.depthWrite = m.material.opacity > .6;
    });
    // frame the boat: pull back and look higher as it opens
    var wide = W > 820 || W > H * 1.3, fit = wide ? 1 : Math.max(1, .95 / cam.aspect);
    var dist = (wide ? Math.max(3500, 5000 / cam.aspect) * (1 + s * .38) : 2500 + 3900 * .62 / cam.aspect + s * (sel ? 2100 : 1500)), ty = 190 + s * 60;
    if (wide) cam.setViewOffset(W, H, -W * (.11 + (sel ? .04 : 0)), 0, W, H); else cam.setViewOffset(W, H, 0, sel ? -H * .12 : -H * .02, W, H);
    cam.position.set(Math.cos(yaw) * Math.cos(pitch) * dist, ty + Math.sin(pitch) * dist, -Math.sin(yaw) * Math.cos(pitch) * dist); cam.lookAt(0, ty, 0); cam.updateProjectionMatrix();
    renderer.render(scene, cam);
    var pos = Object.keys(LAB).map(function (n) {
      var L = LAB[n]; v3.fromArray(L[1]).add(groups[L[0]].position).project(cam); 
      labels[n].classList.toggle('on', ready && s > .8 && (!sel || sel === n)); return { n: n, x: (v3.x + 1) / 2 * W, y: (1 - v3.y) / 2 * H };
    }).sort(function (a, b) { return a.y - b.y; });
    // keep neighbouring labels readable
    pos.forEach(function (p, i) { if (i && !sel) p.y = Math.max(p.y, pos[i - 1].y + 22); labels[p.n].style.transform = 'translate(' + p.x + 'px,' + p.y + 'px) translateY(-50%)'; });
    if (busy && vis) raf = requestAnimationFrame(frame);
  }
  window._ask = { pick: pick, open: function (v) { manual = v; spin = false; sync(); kick(); }, look: function (a, b) { yaw = yawTo = a; pitch = pitchTo = b; spin = false; kick(); } };
  size(); sync();
})();

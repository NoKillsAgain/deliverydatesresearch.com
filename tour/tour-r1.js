/* DDR live tour r1 (staged). One renderer; each site is one JSON file in tour/sites/.
   Usage on a page:
     <link rel="stylesheet" href="tour/tour-r1.css">
     <button data-tour-open="tour/sites/ellendale-nd-r1.json">Take the live tour</button>
     <script src="tour/tour-r1.js" defer></script>
   Add ?tour=<site json path> to open on load. */
(function () {
  'use strict';
  var SELF = document.currentScript ? document.currentScript.src : location.href;
  var BASE = SELF.replace(/[^\/]*$/, '');
  var C = { sea: '#071629', land: '#10294b', line: '#2a4f7e', state: '#1d3f68', gold: '#f2a900', dot: '#8db6ea' };
  var OUT = { 'on time': ['ontime', 'Delivered on time'], 'late': ['late', 'Late'], 'moved': ['moved', 'Moved'], 'still open': ['open', 'Still open'] };
  var esc = function (t) { return String(t == null ? '' : t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); };
  var wx = function (lon) { return (lon + 180) / 360; };
  var wy = function (lat) { var s = Math.sin(Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };

  var geo = null, dots = null, sites = null, loading = null;
  function loadData() {
    if (loading) return loading;
    var j = function (f) { return fetch(BASE + 'data/' + f).then(function (r) { return r.json(); }); };
    loading = Promise.all([j('borders.json'), j('dots-osm.json'), j('public-sites.json')]).then(function (a) {
      var g = a[0], big = new Path2D(), shapes = [];
      function outline(sets, q, coarse) {
        var out = [];
        sets.forEach(function (set) {
          var p = new Path2D();
          set.forEach(function (flat) {
            var x = 0, y = 0;
            for (var i = 0; i < flat.length; i += 2) { x += flat[i]; y += flat[i + 1]; if (i) p.lineTo(x / q, y / q); else p.moveTo(x / q, y / q); }
            p.closePath();
          });
          out.push(p);
        });
        return out;
      }
      geo = { world: outline(g.world, g.q), states: outline(g.states, g.q) };
      dots = a[1].p.map(function (d) { return [wx(d[0]), wy(d[1])]; });
      sites = a[2].sites;
    });
    return loading;
  }

  var ui = null, site = null, step = 0, cam = null, anim = 0, lastFocus = null, W = 0, H = 0;

  function build() {
    var root = document.createElement('div');
    root.className = 'ddr-tour'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Live tour');
    root.innerHTML =
      '<div class="ddr-tour-top"><span class="ddr-tour-brand">Delivery Dates Research · Live tour</span><span class="ddr-tour-nia">Not investment advice.</span><button type="button" class="ddr-tour-x" data-close aria-label="Close the tour">Close ✕</button></div>' +
      '<div class="ddr-tour-stage"><canvas class="ddr-tour-map" aria-hidden="true"></canvas><div class="ddr-tour-credit">Dot locations from © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL). Borders: Natural Earth, US Census Bureau.</div><div data-body></div></div>' +
      '<div class="ddr-tour-bar"><div class="ddr-tour-dots" data-dots></div><span class="ddr-tour-hint">Use ← → to move, Esc to close</span><div class="ddr-tour-nav"><button type="button" data-back>Back</button><button type="button" class="primary" data-next>Next</button></div></div>';
    document.body.appendChild(root);
    ui = { root: root, cv: root.querySelector('canvas'), body: root.querySelector('[data-body]'), dots: root.querySelector('[data-dots]'), back: root.querySelector('[data-back]'), next: root.querySelector('[data-next]'), credit: root.querySelector('.ddr-tour-credit') };
    root.querySelector('[data-close]').addEventListener('click', close);
    ui.back.addEventListener('click', function () { go(step - 1); });
    ui.next.addEventListener('click', function () { if (step >= site.steps.length - 1) close(); else go(step + 1); });
    window.addEventListener('resize', function () { if (ui.root.hasAttribute('open')) { size(); draw(); } });
  }

  function size() {
    var r = ui.cv.parentNode.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height; ui.cv.width = Math.round(W * dpr); ui.cv.height = Math.round(H * dpr);
    ui.cv.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function target(c) {
    c = c || { view: 'world' };
    if (c.view === 'world') {
      var k = Math.max(W / (wx(178) - wx(-168)), H / (wy(-54) - wy(73)));
      return { x: (wx(-168) + wx(178)) / 2, y: (wy(73) + wy(-54)) / 2, k: k };
    }
    var span = c.spanDeg || 10;
    return { x: wx(c.lon), y: wy(c.lat), k: W / (span / 360) };
  }

  function fly(to) {
    cancelAnimationFrame(anim);
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!cam || reduce) { cam = to; draw(); return; }
    var from = { x: cam.x, y: cam.y, lk: Math.log(cam.k) }, t0 = performance.now(), dur = 1100, lk1 = Math.log(to.k);
    (function tick(t) {
      var p = Math.min(1, (t - t0) / dur), e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      cam = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, k: Math.exp(from.lk + (lk1 - from.lk) * e) };
      draw();
      if (p < 1) anim = requestAnimationFrame(tick);
    })(t0);
  }

  function draw() {
    if (!geo || !cam) return;
    var ctx = ui.cv.getContext('2d'), k = cam.k;
    // On phones the panel sits at the bottom, so shift the map focus up.
    var fx = W / 2, fy = W < 760 ? H * 0.24 : H * 0.42;
    if (W >= 760 && site && site.steps[step] && ['promise', 'outcome', 'site'].indexOf(site.steps[step].kind) >= 0) fx = W * 0.66;
    var tx = fx - cam.x * k, ty = fy - cam.y * k;
    ctx.fillStyle = C.sea; ctx.fillRect(0, 0, W, H);
    ctx.save(); ctx.translate(tx, ty); ctx.scale(k, k);
    ctx.fillStyle = C.land; ctx.strokeStyle = C.line; ctx.lineWidth = 0.8 / k; ctx.lineJoin = 'round';
    geo.world.forEach(function (p) { ctx.fill(p); ctx.stroke(p); });
    if (k > 1100) { ctx.strokeStyle = C.state; ctx.lineWidth = 0.7 / k; geo.states.forEach(function (p) { ctx.stroke(p); }); }
    ctx.restore();
    var s = k < 1500 ? 1.6 : k < 20000 ? 2.2 : 3;
    ctx.fillStyle = C.dot; ctx.globalAlpha = 0.6;
    for (var i = 0; i < dots.length; i++) {
      var sx = dots[i][0] * k + tx, sy = dots[i][1] * k + ty;
      if (sx < -4 || sx > W + 4 || sy < -4 || sy > H + 4) continue;
      ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
    sites.forEach(function (st) {
      var x = wx(st.lon) * k + tx, y = wy(st.lat) * k + ty;
      if (x < -10 || x > W + 10 || y < -10 || y > H + 10) return;
      ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fillStyle = C.gold; ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    });
    var st = site.steps[step];
    if (st && ['site', 'promise', 'outcome'].indexOf(st.kind) >= 0) {
      var px = wx(site.lon) * k + tx, py = wy(site.lat) * k + ty;
      ctx.beginPath(); ctx.arc(px, py, 22, 0, 7); ctx.strokeStyle = C.gold; ctx.lineWidth = 2.5; ctx.stroke();
      ctx.beginPath(); ctx.arc(px, py, 7, 0, 7); ctx.fillStyle = C.gold; ctx.fill();
      ctx.font = '600 15px "DDR Sans", sans-serif'; ctx.fillStyle = '#fff';
      ctx.fillText(site.shortName || site.siteName, px + 30, py + 5);
    }
  }

  function srcLine(s) {
    var t = esc(s.source) + (s.accession ? ' · Accession ' + esc(s.accession) : '');
    return s.url ? '<p class="ddr-tour-src"><a href="' + esc(s.url) + '" target="_blank" rel="noopener">' + t + '</a></p>' : '<p class="ddr-tour-src">' + t + '</p>';
  }

  function panel(st) {
    var h = '<div class="ddr-tour-panel' + (st.kind === 'intro' ? ' center' : '') + '">';
    h += '<p class="ddr-tour-kicker">' + esc(st.kicker) + '</p>';
    if (st.kind === 'outcome') {
      var o = OUT[site.outcome] || ['open', site.outcome];
      h += '<div class="ddr-tour-badge ' + o[0] + '">' + esc(site.outcomeLabel || o[1]) + '</div>';
    }
    h += '<h2 class="ddr-tour-title">' + esc(st.title) + '</h2>';
    if (st.quote) h += '<blockquote class="ddr-tour-quote">“' + esc(st.quote) + '”</blockquote>' + srcLine(st);
    if (st.body) h += '<p class="ddr-tour-body">' + esc(st.body) + '</p>';
    if (st.facts) h += '<div class="ddr-tour-facts">' + st.facts.map(function (f) { return '<div><b>' + esc(f[0]) + '</b>' + esc(f[1]) + '</div>'; }).join('') + '</div>';
    if (st.support) h += '<div class="ddr-tour-support">“' + esc(st.support.quote) + '”<p class="ddr-tour-src">' + esc(st.support.source) + '</p></div>';
    if (st.note) h += '<div class="ddr-tour-support">' + esc(st.note) + '<p class="ddr-tour-src">' + esc(st.noteSource) + '</p></div>';
    return h + '</div>';
  }

  function exitCard(st) {
    function box(b) {
      return '<div class="ddr-card-box"><div class="ddr-card-lab">' + esc(b.label) + '</div><div class="ddr-card-src">' + esc(b.source) + '</div><p class="ddr-card-q">“' + esc(b.quote) + '”</p><div class="ddr-card-foot">' + esc(b.foot) + '</div></div>';
    }
    return '<div class="ddr-tour-exit"><div class="ddr-card">' +
      '<div class="ddr-card-top"><span>Delivery Dates Research</span><span>' + esc(site.company) + ' · ' + esc(site.location) + '</span></div>' +
      '<h3>' + esc(st.title) + '</h3><p class="ddr-card-sub">' + esc(st.kicker) + '</p>' +
      '<div class="ddr-card-cols">' + box(st.left) + box(st.right) + '</div>' +
      '<div class="ddr-card-bottom"><span>' + esc(st.sources) + '<br>deliverydatesresearch.com</span><span style="text-align:right">Not investment advice.<br>Research assisted by AI, checked against SEC filings.</span></div>' +
      '</div></div>';
  }

  function render() {
    var st = site.steps[step], n = site.steps.length;
    ui.body.innerHTML = st.kind === 'exit' ? exitCard(st) : panel(st);
    ui.cv.style.visibility = st.kind === 'exit' ? 'hidden' : 'visible';
    ui.credit.style.display = st.kind === 'exit' ? 'none' : '';
    ui.dots.innerHTML = site.steps.map(function (_, i) { return '<i' + (i === step ? ' class="on"' : '') + '></i>'; }).join('');
    ui.back.disabled = step === 0;
    ui.next.textContent = step === 0 ? 'Start the tour' : step === n - 1 ? 'Done' : 'Next';
    fly(target(st.camera));
  }

  function go(i) { if (!site) return; step = Math.max(0, Math.min(site.steps.length - 1, i)); render(); }

  function open(path) {
    if (!ui) build();
    lastFocus = document.activeElement;
    Promise.all([fetch(path).then(function (r) { return r.json(); }), loadData()]).then(function (a) {
      site = a[0]; step = 0; cam = null;
      ui.root.setAttribute('open', ''); document.documentElement.style.overflow = 'hidden';
      size(); render(); ui.next.focus();
    }).catch(function (e) { console.error('tour failed', e); });
  }

  function close() {
    if (!ui) return;
    cancelAnimationFrame(anim);
    ui.root.removeAttribute('open'); document.documentElement.style.overflow = '';
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-tour-open]');
    if (b) { e.preventDefault(); open(b.getAttribute('data-tour-open')); }
  });
  document.addEventListener('keydown', function (e) {
    if (!ui || !ui.root.hasAttribute('open')) return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); if (step < site.steps.length - 1) go(step + 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(step - 1); }
    else if (e.key === 'Tab') {
      var f = Array.prototype.filter.call(ui.root.querySelectorAll('button:not([disabled]),a[href]'), function (x) { return x.offsetParent !== null; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
  var q = new URLSearchParams(location.search).get('tour');
  if (q) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { open(q); }); else open(q); }
  window.DDRTour = { open: open, close: close, go: go, state: function () { return { step: step, open: !!(ui && ui.root.hasAttribute('open')) }; } };
})();
